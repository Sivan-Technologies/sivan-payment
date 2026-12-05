import crypto from 'node:crypto';
import { z } from 'zod';
import { badRequest } from '../../shared/errors.js';
import { db } from '../../database/json-database.js';
import { env } from '../../config/env.js';
import { paystackBaseUrl, paystackHeaders, paystackMode } from '../../config/paystackConfig.js';
import { getUnifiedBalance, invalidateUnifiedBalanceCache } from '../../balances/unified-balance.service.js';
import { createBalanceLedgerEntry } from '../../balances/balance.service.js';
import { assertWithdrawalAuthorised } from '../../identity/withdrawal-pin.guard.js';
import { hasWithdrawalPin } from '../../identity/withdrawal-pin.service.js';
import { getBankingRailAdapter } from '../../banking-rail/banking-rail-registry.js';
import { NombaBankingRailAdapter } from '../../banking-rail/adapters/nomba.adapter.js';
import { resolveBankId, resolveNgnBankAccount } from './ngn-banks.service.js';
import { resolvePaymentUserId, getUserNgnBalance } from './sivanUtilityService.js';
import { calculateNgnOutboundTransferFee } from './ngn-transfer-fee.service.js';
import { eventDropsService, EventDropError } from '../../campaigns/event-drops.service.js';
import type { NgnTransferRecord, NgnQuoteRecord } from '../types/ngn.types.js';
import type { TransferRecord } from '../../banking-rail/banking-rail.adapter.js';

export interface PaystackBank {
  id: number;
  name: string;
  slug: string;
  code: string;
  longcode?: string;
  gateway?: string;
  payWithBank?: boolean;
  active?: boolean;
  country?: string;
  currency?: string;
  type?: string;
}

export interface ResolvedPaystackAccount {
  accountNumber: string;
  accountName: string;
  bankCode: string;
  bankName?: string;
}

export const executePaystackTransferSchema = z.object({
  accountNumber: z.string().regex(/^\d{10}$/, 'Account number must be 10 digits'),
  bankCode: z.string().min(1, 'Bank code is required'),
  bankName: z.string().optional(),
  accountName: z.string().optional(),
  amount: z.number().positive().min(100, 'Minimum transfer amount is 100 NGN'),
  pin: z.string().min(4).max(12).optional(),
  stepUpToken: z.string().optional(),
  narration: z.string().max(100).optional(),
});

export type ExecutePaystackTransferInput = z.infer<typeof executePaystackTransferSchema>;

// In-memory cache for bank list to avoid hitting Paystack API repeatedly
let cachedBanks: PaystackBank[] | null = null;
let cacheExpiresAt = 0;

/**
 * In-flight duplicate transfer guard (30-second dedup window).
 * Prevents double-spending when network jitter or double-taps occur.
 */
const recentBankTransferKeys = new Map<string, number>();
const BANK_TRANSFER_DEDUP_MS = 30_000;

function bankTransferDedupKey(userId: string, amount: number, destinationNuban: string): string {
  return `${userId}:${amount}:${destinationNuban}`;
}

function pruneExpiredBankTransferKeys(): void {
  const now = Date.now();
  for (const [key, ts] of recentBankTransferKeys.entries()) {
    if (now - ts > BANK_TRANSFER_DEDUP_MS) recentBankTransferKeys.delete(key);
  }
}
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

const POPULAR_BANK_CODES = [
  '999992', // OPay
  '999991', // PalmPay
  '50211',  // Kuda
  '50515',  // Moniepoint
  '058',    // GTBank
  '044',    // Access Bank
  '057',    // Zenith Bank
  '033',    // UBA
  '011',    // First Bank
];

const FALLBACK_BANKS: PaystackBank[] = [
  { id: 999992, name: 'OPay', slug: 'opay', code: '999992', active: true },
  { id: 999991, name: 'PalmPay', slug: 'palmpay', code: '999991', active: true },
  { id: 50211, name: 'Kuda Bank', slug: 'kuda-bank', code: '50211', active: true },
  { id: 50515, name: 'Moniepoint MFB', slug: 'moniepoint-mfb', code: '50515', active: true },
  { id: 58, name: 'Guaranty Trust Bank', slug: 'guaranty-trust-bank', code: '058', active: true },
  { id: 44, name: 'Access Bank', slug: 'access-bank', code: '044', active: true },
  { id: 57, name: 'Zenith Bank', slug: 'zenith-bank', code: '057', active: true },
  { id: 33, name: 'United Bank For Africa', slug: 'united-bank-for-africa', code: '033', active: true },
  { id: 11, name: 'First Bank of Nigeria', slug: 'first-bank-of-nigeria', code: '011', active: true },
];

/**
 * Lists banks supported by Paystack for NGN transfers.
 * Results are cached in memory for 1 hour.
 */
export async function listPaystackBanks(currency = 'NGN'): Promise<PaystackBank[]> {
  const now = Date.now();
  if (cachedBanks && now < cacheExpiresAt) {
    return cachedBanks;
  }

  try {
    const res = await fetch(`${paystackBaseUrl()}/bank?currency=${encodeURIComponent(currency)}`, {
      method: 'GET',
      headers: paystackHeaders(),
      signal: AbortSignal.timeout(15_000),
    });

    const body: any = await res.json();
    if (body?.status && Array.isArray(body?.data)) {
      const rawBanks: any[] = body.data;
      const parsed: PaystackBank[] = rawBanks
        .filter((b) => b && b.active !== false && b.is_deleted !== true)
        .map((b) => ({
          id: Number(b.id || 0),
          name: String(b.name || '').trim(),
          slug: String(b.slug || '').trim(),
          code: String(b.code || '').trim(),
          longcode: b.longcode ? String(b.longcode).trim() : undefined,
          gateway: b.gateway ? String(b.gateway).trim() : undefined,
          payWithBank: Boolean(b.pay_with_bank),
          active: Boolean(b.active),
          country: b.country ? String(b.country).trim() : 'Nigeria',
          currency: b.currency ? String(b.currency).trim() : 'NGN',
          type: b.type ? String(b.type).trim() : 'nuban',
        }));

      // Sort popular banks to top, followed by alphabetical
      parsed.sort((a, b) => {
        const aPop = POPULAR_BANK_CODES.indexOf(a.code);
        const bPop = POPULAR_BANK_CODES.indexOf(b.code);
        if (aPop !== -1 && bPop !== -1) return aPop - bPop;
        if (aPop !== -1) return -1;
        if (bPop !== -1) return 1;
        return a.name.localeCompare(b.name);
      });

      cachedBanks = parsed;
      cacheExpiresAt = now + CACHE_TTL_MS;
      return parsed;
    }
  } catch (error) {
    console.warn('[paystack-outbound] Failed to fetch bank list from Paystack:', error);
  }

  // Graceful fallback to common banks
  return cachedBanks || FALLBACK_BANKS;
}

const BANK_MATCH_STOP_WORDS = new Set([
  'bank',
  'limited',
  'ltd',
  'plc',
  'nigeria',
  'nig',
  'services',
  'service',
  'digital',
  'mfb',
  'microfinance',
  'psb',
  'payment',
  'payments',
  'the',
  'of',
  'and',
  'for',
  'com',
]);

function bankSearchTokens(value: string): string[] {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !BANK_MATCH_STOP_WORDS.has(token));
}

/**
 * Resolves a standard CBN/NIBSS clearing bank code from Paystack's live bank directory.
 * Never invents or defaults to a fallback bank code when no confident match exists.
 */
export async function resolveNigerianBankCodeFromDirectory(input: {
  bankCode?: string | null;
  bankName?: string | null;
  provider?: string | null;
  bankId?: string | null;
}): Promise<string> {
  const rawCode = String(input.bankCode || '').trim();
  const provider = String(input.provider || '').trim().toLowerCase();
  const banks = await listPaystackBanks('NGN').catch(() => []);

  // 1. Direct clearing-code match in live bank directory
  if (rawCode) {
    const exactByCode = banks.find((b) => b.code === rawCode);
    if (exactByCode) return exactByCode.code;
    if (/^\d{3,6}$/.test(rawCode) && provider !== 'breet') {
      return rawCode;
    }
  }

  let candidateName = String(input.bankName || '').trim();
  const bankId = String(input.bankId || '').trim();

  // 2. If stored record only has a Breet internal bank ID, enrich name/slug from Breet's live list
  if (!candidateName && provider === 'breet' && bankId) {
    try {
      const { listNgnBanks } = await import('./ngn-banks.service.js');
      const breetBanks = await listNgnBanks('ngn');
      const matched = breetBanks.find((b) => String(b.id) === bankId);
      if (matched?.name) {
        candidateName = `${matched.name} ${matched.slug || ''}`.trim();
      }
    } catch {
      // Ignore if Breet directory unavailable
    }
  }

  if (!candidateName) return '';

  const normalizedQuery = candidateName.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const queryTokens = bankSearchTokens(candidateName);

  const expandedTokens = new Set<string>(queryTokens);
  if (expandedTokens.has('gtb') || expandedTokens.has('gtbank')) {
    expandedTokens.add('guaranty');
    expandedTokens.add('trust');
  }
  if (expandedTokens.has('fcmb')) {
    expandedTokens.add('first');
    expandedTokens.add('city');
    expandedTokens.add('monument');
  }

  let bestCode = '';
  let bestScore = 0;

  for (const bank of banks) {
    const nameNorm = bank.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const slugNorm = bank.slug.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

    if (nameNorm === normalizedQuery || slugNorm === normalizedQuery) {
      return bank.code;
    }

    const targetTokens = new Set([...bankSearchTokens(bank.name), ...bankSearchTokens(bank.slug)]);
    let score = 0;
    for (const qt of expandedTokens) {
      if (targetTokens.has(qt)) {
        score += qt === slugNorm ? 3 : 2;
      } else if (slugNorm.includes(qt) || nameNorm.includes(qt)) {
        score += 1;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestCode = bank.code;
    }
  }

  return bestScore >= 2 ? bestCode : '';
}

/**
 * Resolves an account number against a destination bank code.
 * Routes through the active resolution aggregator:
 *   1. Nomba live NIBSS name enquiry (/v1/transfers/bank/lookup)
 *   2. Breet NGN bank resolution fallback
 *   3. Paystack /bank/resolve fallback (if Paystack is active)
 */
export async function resolvePaystackBankAccount(
  bankCode: string,
  accountNumber: string
): Promise<ResolvedPaystackAccount> {
  const cleanAccount = String(accountNumber || '').trim();
  const cleanBank = String(bankCode || '').trim();

  if (!/^\d{10}$/.test(cleanAccount)) {
    throw badRequest('Nigerian bank account number must be exactly 10 digits.');
  }
  if (!cleanBank) {
    throw badRequest('Bank code is required.');
  }

  let lastError: any = null;

  // 1. Primary: Nomba NIBSS Name Enquiry (matches live payout rail)
  try {
    const nomba = new NombaBankingRailAdapter();
    if (nomba.isConfigured()) {
      const resolved = await nomba.lookupBankAccount(cleanAccount, cleanBank);
      if (resolved?.accountName) {
        return {
          accountNumber: resolved.accountNumber,
          accountName: resolved.accountName,
          bankCode: cleanBank,
        };
      }
    }
  } catch (err: any) {
    lastError = err;
    console.warn(`[resolvePaystackBankAccount] Nomba lookup failed for bank=${cleanBank}:`, err?.message || err);
  }

  // 2. Fallback: Breet NGN Bank Resolution
  try {
    const breetBankId = await resolveBankId(cleanBank);
    const resolved = await resolveNgnBankAccount(breetBankId, cleanAccount, 'ngn');
    if (resolved?.accountName) {
      return {
        accountNumber: String(resolved.accountNumber || cleanAccount),
        accountName: String(resolved.accountName).trim(),
        bankCode: cleanBank,
        bankName: resolved.bankName,
      };
    }
  } catch (err: any) {
    lastError = err;
    console.warn(`[resolvePaystackBankAccount] Breet lookup failed for bank=${cleanBank}:`, err?.message || err);
  }

  // 3. Legacy Fallback: Paystack /bank/resolve
  try {
    const url = `${paystackBaseUrl()}/bank/resolve?account_number=${encodeURIComponent(cleanAccount)}&bank_code=${encodeURIComponent(cleanBank)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: paystackHeaders(),
      signal: AbortSignal.timeout(15_000),
    });

    const data: any = await res.json();
    if (data?.status && data?.data?.account_name) {
      return {
        accountNumber: String(data.data.account_number || cleanAccount),
        accountName: String(data.data.account_name).trim(),
        bankCode: cleanBank,
      };
    }
    throw badRequest(data?.message || 'Could not resolve account name. Check the account number and bank code.');
  } catch (error: any) {
    const msg = lastError?.message || error?.message || 'Could not resolve account name.';
    throw badRequest(`Bank resolution failed: ${msg}`);
  }
}

/**
 * Executes an outbound NGN bank transfer from the user's Sivan ledger balance
 * to an external Nigerian bank account via Paystack Transfers API.
 *
 * Adheres strictly to the Financial Ledger Integrity Protocol:
 * 1. PIN / Step-Up Authorization verified before touching user balance.
 * 2. Balance verified in unified Sivan ledger.
 * 3. Ledger Hold placed atomically before provider call.
 * 4. Stable providerRef used as idempotency key.
 * 5. If provider rejects immediately, hold is atomically released and logged.
 * 6. Provider outcome recorded in NgnTransferRecord. Finalization happens on webhook
 *    or on authoritative query.
 */
export async function executePaystackNgnBankTransfer(
  userId: string,
  rawInput: ExecutePaystackTransferInput
) {
  const input = executePaystackTransferSchema.parse(rawInput);
  const canonicalUserId = await resolvePaymentUserId(userId).catch(() => userId);

  // 1. PIN / Authorization Check
  const configured = (await hasWithdrawalPin(canonicalUserId)) || (await hasWithdrawalPin(userId));
  if (configured || env.WITHDRAWAL_PIN_ENFORCED || input.pin || input.stepUpToken) {
    try {
      await assertWithdrawalAuthorised({
        userId: canonicalUserId,
        pin: input.pin,
        stepUpToken: input.stepUpToken,
        amount: input.amount.toFixed(2),
        currency: 'NGN',
        destinationRef: `${input.bankCode}:${input.accountNumber}`,
      });
    } catch (authErr: any) {
      if (canonicalUserId !== userId) {
        await assertWithdrawalAuthorised({
          userId,
          pin: input.pin,
          stepUpToken: input.stepUpToken,
          amount: input.amount.toFixed(2),
          currency: 'NGN',
          destinationRef: `${input.bankCode}:${input.accountNumber}`,
        });
      } else {
        throw authErr;
      }
    }
  }

  // 2. Balance & Transfer Fee Calculation (with Event Drop withdrawal fee override & anti-Sybil NUBAN guard)
  const feeCalc = await calculateNgnOutboundTransferFee(input.amount);
  let eventWinnerOverride: { winnerId: string; campaignId: string; withdrawalFeeNgn: number } | null = null;
  try {
    eventWinnerOverride = await eventDropsService.resolveWinnerWithdrawalOverride(canonicalUserId, input.accountNumber);
  } catch (err: any) {
    if (err instanceof EventDropError) {
      throw badRequest(err.message);
    }
  }
  if (eventWinnerOverride) {
    feeCalc.networkFee = eventWinnerOverride.withdrawalFeeNgn;
    feeCalc.totalFee = eventWinnerOverride.withdrawalFeeNgn + feeCalc.stampDuty;
    feeCalc.totalDebit = input.amount + feeCalc.totalFee;
  }
  const totalRequired = input.amount + feeCalc.totalFee;

  const unified = await getUnifiedBalance(canonicalUserId, true);
  const ngnBal = (unified.balances as any[]).find((b) => String(b.asset).toLowerCase() === 'ngn');
  let availableNgn = Number(ngnBal?.availableBalance ?? ngnBal?.spendable ?? '0');
  if (!Number.isFinite(availableNgn) || availableNgn <= 0) {
    availableNgn = await getUserNgnBalance(canonicalUserId).catch(() => 0);
  }
  if (!Number.isFinite(availableNgn) || availableNgn < totalRequired) {
    const availFormatted = availableNgn.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const reqFormatted = totalRequired.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const principalFormatted = input.amount.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    throw badRequest(
      `Insufficient NGN balance. Available: ₦${availFormatted}, required: ₦${reqFormatted} (Transfer: ₦${principalFormatted} + Network Fee: ₦${feeCalc.networkFee}${feeCalc.stampDuty > 0 ? ` + Stamp Duty: ₦${feeCalc.stampDuty}` : ''})`
    );
  }

  // 3. Guard: In-Flight Duplicate Transfer Check (30-second dedup window)
  pruneExpiredBankTransferKeys();
  const dedup = bankTransferDedupKey(canonicalUserId, input.amount, input.accountNumber);
  const inFlightAt = recentBankTransferKeys.get(dedup);
  if (inFlightAt && Date.now() - inFlightAt < BANK_TRANSFER_DEDUP_MS) {
    throw badRequest('A transfer with the same amount and recipient is already in flight. Please wait 30 seconds.');
  }
  recentBankTransferKeys.set(dedup, Date.now());

  // 4. Stable Identifiers
  const transferId = `ngntx_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  const providerRef = `ps_out_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const now = new Date().toISOString();

  // 5. Atomic Ledger Hold (Holds Principal + Transfer Fee + Stamp Duty)
  await createBalanceLedgerEntry(
    {
      userId: canonicalUserId,
      asset: 'ngn',
      amount: totalRequired.toFixed(2),
      kind: 'hold',
      status: 'held',
      sourceType: 'ngn_cashout',
      sourceId: transferId,
      description: `Hold NGN for outbound Paystack transfer to ${input.accountNumber} (${input.bankName ?? input.bankCode}) - Principal: ₦${input.amount}, Fee: ₦${feeCalc.networkFee}, Stamp Duty: ₦${feeCalc.stampDuty}`,
      transferId,
    },
    { actorType: 'user', actorId: canonicalUserId }
  );

  if (eventWinnerOverride) {
    void eventDropsService
      .markWinnerWithdrawn(eventWinnerOverride.winnerId, input.accountNumber, transferId)
      .catch((err) => console.warn('[event-drops] markWinnerWithdrawn notice:', err?.message || err));
  }

  // 5. Initial Quote & Transfer Records in Database
  const quoteId = `ngnq_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  const quoteRecord: NgnQuoteRecord = {
    id: quoteId,
    userId: canonicalUserId,
    direction: 'offramp',
    provider: 'paystack',
    sourceCurrency: 'ngn',
    destinationCurrency: 'ngn',
    sourceAmount: totalRequired.toFixed(2),
    destinationAmount: input.amount.toFixed(2),
    rate: '1.00',
    feeAmount: feeCalc.totalFee.toFixed(2),
    status: 'quote_accepted',
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    createdAt: now,
    updatedAt: now,
  };
  await db.upsertNgnQuoteRecord(quoteRecord);

  const transferRecord: NgnTransferRecord = {
    id: transferId,
    quoteId,
    userId: canonicalUserId,
    direction: 'offramp',
    provider: 'paystack',
    sourceCurrency: 'ngn',
    destinationCurrency: 'ngn',
    sourceAmount: totalRequired.toFixed(2),
    destinationAmount: input.amount.toFixed(2),
    rate: '1.00',
    feeAmount: feeCalc.totalFee.toFixed(2),
    status: 'bank_processing',
    bankReference: providerRef,
    settlementReference: providerRef,
    createdAt: now,
    updatedAt: now,
    metadata: {
      accountNumber: input.accountNumber,
      bankCode: input.bankCode,
      bankName: input.bankName,
      accountName: input.accountName,
      narration: input.narration,
      providerRef,
      principalAmount: input.amount,
      networkFee: feeCalc.networkFee,
      stampDuty: feeCalc.stampDuty,
      totalFee: feeCalc.totalFee,
      totalDebit: totalRequired,
    },
  };
  await db.upsertNgnTransferRecord(transferRecord);

  // 6. Dispatch via BankingRailAggregator (9PSB primary -> Nomba failover)
  const releaseHoldOnFailure = async (reason: string): Promise<never> => {
    recentBankTransferKeys.delete(dedup);
    await createBalanceLedgerEntry(
      {
        userId: canonicalUserId,
        asset: 'ngn',
        amount: totalRequired.toFixed(2),
        kind: 'hold_release',
        status: 'available',
        sourceType: 'ngn_cashout',
        sourceId: transferId,
        description: `Release hold for rejected bank transfer: ${reason}`,
        transferId,
      },
      { actorType: 'system', actorId: 'sivan-payment' }
    );

    await db.upsertNgnTransferRecord({
      ...transferRecord,
      status: 'failed',
      updatedAt: new Date().toISOString(),
      metadata: {
        ...(transferRecord.metadata as any),
        failureReason: reason,
      },
    });

    throw badRequest(`Bank transfer failed: ${reason}`);
  };

  const adapter = getBankingRailAdapter('aggregator');
  let result: TransferRecord;
  try {
    result = await adapter.createTransfer({
      userId: canonicalUserId,
      accountNumber: input.accountNumber,
      bankCode: input.bankCode,
      accountName: input.accountName,
      amountKobo: Math.round(input.amount * 100),
      providerRef,
      narration: input.narration || `Sivan transfer for ${canonicalUserId}`,
    });
  } catch (err: any) {
    return releaseHoldOnFailure(err?.message ?? 'Rejected by banking rail');
  }

  if (result.status === 'failed') {
    return releaseHoldOnFailure(result.failureReason ?? 'Rejected by banking rail');
  }

  // 7. Update Transfer Record with Provider Response
  const updatedRecord: NgnTransferRecord = {
    ...transferRecord,
    providerTransferId: result.providerTransferId,
    updatedAt: new Date().toISOString(),
    metadata: {
      ...(transferRecord.metadata as any),
      paystackTransferCode: result.providerTransferId,
      providerStatus: result.status,
      raw: result.raw,
    },
  };

  // If already confirmed (e.g., synchronous test bank success)
  if (result.status === 'success') {
    updatedRecord.status = 'completed';
    updatedRecord.completedAt = new Date().toISOString();
    await createBalanceLedgerEntry(
      {
        userId: canonicalUserId,
        asset: 'ngn',
        amount: totalRequired.toFixed(2),
        kind: 'debit_transfer',
        status: 'completed',
        sourceType: 'ngn_cashout',
        sourceId: transferId,
        description: `Debit held NGN after Paystack transfer completion (${providerRef})`,
        transferId,
      },
      { actorType: 'provider', actorId: 'paystack' }
    );
  }

  await db.upsertNgnTransferRecord(updatedRecord);
  invalidateUnifiedBalanceCache(canonicalUserId);
  if (canonicalUserId !== userId) {
    invalidateUnifiedBalanceCache(userId);
  }

  return {
    success: true,
    transferId,
    providerRef,
    providerTransferId: result.providerTransferId,
    status: updatedRecord.status,
    amount: input.amount,
    currency: 'NGN',
    fee: {
      networkFee: feeCalc.networkFee,
      stampDuty: feeCalc.stampDuty,
      totalFee: feeCalc.totalFee,
      totalDebit: totalRequired,
    },
    recipient: {
      accountNumber: input.accountNumber,
      bankCode: input.bankCode,
      bankName: input.bankName,
      accountName: input.accountName,
    },
  };
}
