import crypto from 'node:crypto';
import type pg from 'pg';
import { db } from '../../database/json-database.js';
import { CELO_CNGN_MAINNET, CELO_CNGN_DECIMALS } from '../../wallets/celo/celo-rpc.js';
import { fraudClient, type FraudEvaluationResult } from '../../security/fraud-client.js';
import { createBalanceLedgerEntry } from '../../balances/balance.service.js';
import { executeForService } from '../../ngn/provider/utility-registry.js';
import { ensureUtilityRoutingLoaded, getPrimaryProviderForService } from '../../ngn/service/utility-routing.service.js';
import { detectTelcoOperator, normalizeDomesticPhone } from '../../ngn/types/utilityTypes.js';
import {
  executeElectricityInquiry,
  executeCableTvInquiry,
  executeBettingInquiry,
} from '../../ngn/service/sivanUtilityService.js';
import {
  cngnTreasuryBridgeService,
  CngnTreasuryBridgeService,
  CngnBridgeError,
  CNGN_UTILITY_CATEGORIES,
  type CngnUtilityCategory,
} from './cngn-treasury-bridge.service.js';
import {
  executeExactCngnOnChainRefund,
  type CngnRefundStatus,
  type ExactCngnRefundParams,
  type ExactCngnRefundResult,
} from './cngn-refund.service.js';

export type CngnUtilityIntentStatus =
  | 'AWAITING_CNGN'
  | 'CNGN_VERIFIED'
  | 'COMPLETED'
  | 'FAILED_REFUNDED_ON_CHAIN'
  | 'FAILED_REFUND_PENDING'
  | 'FAILED_REFUNDED_TO_NGN_BALANCE'
  | 'EXPIRED'
  | 'SANDBOX_SIMULATED';

export interface CngnUtilityIntentRecord {
  id: string;
  environment: 'sandbox' | 'live';
  partnerKeyId?: string | null;
  userId: string;
  agentId?: string | null;
  serviceType: CngnUtilityCategory;
  targetPayload: Record<string, any>;
  verifiedCustomerName?: string | null;
  billAmountNgn: number;
  feeNgn: number;
  totalCngn: number;
  expectedCngnRaw: string;
  receivedCngnRaw?: string | null;
  treasuryWallet: string;
  status: CngnUtilityIntentStatus;
  celoTxHash?: string | null;
  celoLogIndex?: number | null;
  senderWallet?: string | null;
  fulfilledProvider?: string | null;
  utilityReceiptRef?: string | null;
  electricityToken?: string | null;
  failureReason?: string | null;
  fraudVerdict?: string | null;
  refundStatus?: CngnRefundStatus;
  refundTxHash?: string | null;
  refundAmountRaw?: string | null;
  refundError?: string | null;
  refundedAt?: string | null;
  createdAt: string;
  expiresAt: string;
  completedAt?: string | null;
}

export interface CreateCngnUtilityIntentInput {
  requestId?: string;
  environment: 'sandbox' | 'live';
  partnerKeyId?: string;
  userId?: string;
  agentId?: string;
  serviceType: CngnUtilityCategory;
  amountNgn: number;
  targetPayload: Record<string, any>;
  ipAddress?: string;
}

export interface CngnUtilitiesDeps {
  useMemoryStore?: boolean;
  bridge?: CngnTreasuryBridgeService;
  verifyTarget?: (serviceType: CngnUtilityCategory, payload: Record<string, any>) => Promise<{ customerName?: string }>;
  evaluateFraud?: (input: Parameters<typeof fraudClient.evaluate>[0]) => Promise<FraudEvaluationResult>;
  creditUserNgn?: (params: { userId: string; amountNgn: number; intentId: string; serviceType: CngnUtilityCategory }) => Promise<void>;
  fulfillUtility?: (intent: CngnUtilityIntentRecord) => Promise<{ receiptRef: string; token?: string }>;
  refundBroadcaster?: (params: ExactCngnRefundParams) => Promise<ExactCngnRefundResult>;
}

function getTreasuryWalletFromEnv(): string {
  const wallet = (process.env.CELO_CNGN_TREASURY_ADDRESS || process.env.SIVAN_CELO_AGENT_ADDRESS || '').trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
    throw new CngnBridgeError(
      503,
      'TREASURY_NOT_CONFIGURED',
      'Sivan Celo cNGN treasury wallet is not configured in environment variables.'
    );
  }
  return wallet;
}

export class CngnUtilitiesService {
  private schemaReady = false;
  private memoryIntents = new Map<string, CngnUtilityIntentRecord>();
  private deps: CngnUtilitiesDeps;

  constructor(deps: CngnUtilitiesDeps = {}) {
    this.deps = deps;
  }

  private getBridge(): CngnTreasuryBridgeService {
    return this.deps.bridge || cngnTreasuryBridgeService;
  }

  private getPool(): pg.Pool | null {
    if (this.deps.useMemoryStore) return null;
    const database: any = db;
    if (typeof database?.getPool === 'function') {
      try {
        return database.getPool();
      } catch {
        return null;
      }
    }
    return null;
  }

  public async ensureSchema(): Promise<void> {
    if (this.schemaReady) return;
    await this.getBridge().ensureSchema();
    const pool = this.getPool();
    if (!pool) {
      this.schemaReady = true;
      return;
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS cngn_utility_intents (
        id TEXT PRIMARY KEY,
        environment TEXT NOT NULL,
        partner_key_id TEXT,
        user_id TEXT NOT NULL,
        agent_id TEXT,
        service_type TEXT NOT NULL,
        target_payload JSONB NOT NULL,
        verified_customer_name TEXT,
        bill_amount_ngn NUMERIC(18,2) NOT NULL,
        fee_ngn NUMERIC(18,2) NOT NULL,
        total_cngn NUMERIC(18,2) NOT NULL,
        expected_cngn_raw TEXT NOT NULL,
        received_cngn_raw TEXT,
        treasury_wallet TEXT NOT NULL,
        status TEXT NOT NULL,
        celo_tx_hash TEXT,
        celo_log_index INTEGER,
        sender_wallet TEXT,
        utility_receipt_ref TEXT,
        electricity_token TEXT,
        failure_reason TEXT,
        fraud_verdict TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        completed_at TIMESTAMPTZ
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_cngn_utility_intents_tx_log_unique
        ON cngn_utility_intents (LOWER(celo_tx_hash), celo_log_index)
        WHERE celo_tx_hash IS NOT NULL;

      CREATE INDEX IF NOT EXISTS idx_cngn_utility_intents_created
        ON cngn_utility_intents (created_at DESC);

      ALTER TABLE cngn_utility_intents
        ADD COLUMN IF NOT EXISTS refund_status TEXT NOT NULL DEFAULT 'NONE';
      ALTER TABLE cngn_utility_intents
        ADD COLUMN IF NOT EXISTS refund_tx_hash TEXT;
      ALTER TABLE cngn_utility_intents
        ADD COLUMN IF NOT EXISTS refund_amount_raw TEXT;
      ALTER TABLE cngn_utility_intents
        ADD COLUMN IF NOT EXISTS refund_error TEXT;
      ALTER TABLE cngn_utility_intents
        ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
      ALTER TABLE cngn_utility_intents
        ADD COLUMN IF NOT EXISTS fulfilled_provider TEXT;
    `);

    this.schemaReady = true;
  }

  private mapRow(r: any): CngnUtilityIntentRecord {
    return {
      id: String(r.id),
      environment: r.environment === 'sandbox' ? 'sandbox' : 'live',
      partnerKeyId: r.partner_key_id || null,
      userId: String(r.user_id),
      agentId: r.agent_id || null,
      serviceType: String(r.service_type) as CngnUtilityCategory,
      targetPayload: (r.target_payload && typeof r.target_payload === 'object' ? r.target_payload : {}) as Record<string, any>,
      verifiedCustomerName: r.verified_customer_name || null,
      billAmountNgn: Number(r.bill_amount_ngn),
      feeNgn: Number(r.fee_ngn),
      totalCngn: Number(r.total_cngn),
      expectedCngnRaw: String(r.expected_cngn_raw),
      receivedCngnRaw: r.received_cngn_raw ? String(r.received_cngn_raw) : null,
      treasuryWallet: String(r.treasury_wallet),
      status: String(r.status) as CngnUtilityIntentStatus,
      celoTxHash: r.celo_tx_hash || null,
      celoLogIndex: r.celo_log_index !== null && r.celo_log_index !== undefined ? Number(r.celo_log_index) : null,
      senderWallet: r.sender_wallet || null,
      fulfilledProvider: r.fulfilled_provider || null,
      utilityReceiptRef: r.utility_receipt_ref || null,
      electricityToken: r.electricity_token || null,
      failureReason: r.failure_reason || null,
      fraudVerdict: r.fraud_verdict || null,
      refundStatus: (r.refund_status || 'NONE') as CngnRefundStatus,
      refundTxHash: r.refund_tx_hash || null,
      refundAmountRaw: r.refund_amount_raw != null ? String(r.refund_amount_raw) : null,
      refundError: r.refund_error || null,
      refundedAt: r.refunded_at ? new Date(r.refunded_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
      expiresAt: new Date(r.expires_at).toISOString(),
      completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
    };
  }

  private async runPreFlightTargetValidation(
    serviceType: CngnUtilityCategory,
    payload: Record<string, any>,
    environment: 'sandbox' | 'live'
  ): Promise<{ customerName?: string }> {
    if (this.deps.verifyTarget) {
      return this.deps.verifyTarget(serviceType, payload);
    }

    if (serviceType === 'airtime' || serviceType === 'data') {
      const phone = String(payload.phoneNumber || payload.phone || '').replace(/\D/g, '');
      const network = String(payload.network || '').trim();
      if (phone.length < 10) {
        throw new CngnBridgeError(400, 'INVALID_PHONE', 'A valid Nigerian phoneNumber is required.');
      }
      if (!network) {
        throw new CngnBridgeError(400, 'INVALID_NETWORK', 'network (MTN, Airtel, Glo, 9mobile) is required.');
      }
      return {};
    }

    if (environment === 'sandbox') {
      return { customerName: 'SANDBOX VERIFIED CUSTOMER' };
    }

    if (serviceType === 'electricity') {
      const meterNumber = String(payload.meterNumber || payload.customerId || '').trim();
      const disco = String(payload.disco || payload.provider || '').trim();
      const meterType = String(payload.meterType || 'prepaid').toLowerCase() === 'postpaid' ? 'postpaid' : 'prepaid';
      if (!meterNumber || !disco) {
        throw new CngnBridgeError(400, 'INVALID_ELECTRICITY_TARGET', 'meterNumber and disco are required.');
      }
      const res = await executeElectricityInquiry({
        userId: 'cngn-preflight',
        disco: disco.toLowerCase() as any,
        meterNumber,
        meterType,
      });
      return { customerName: (res as any)?.customerName || (res as any)?.name || undefined };
    }

    if (serviceType === 'cable') {
      const smartcardNumber = String(payload.smartcardNumber || payload.customerId || '').trim();
      const cableTvType = String(payload.provider || payload.cableTvType || '').trim();
      if (!smartcardNumber || !cableTvType) {
        throw new CngnBridgeError(400, 'INVALID_CABLE_TARGET', 'smartcardNumber and provider are required.');
      }
      const res = await executeCableTvInquiry({
        cableTvType,
        customerId: smartcardNumber,
      });
      return { customerName: (res as any)?.customerName || (res as any)?.name || undefined };
    }

    if (serviceType === 'betting') {
      const customerId = String(payload.customerId || '').trim();
      const provider = String(payload.provider || payload.bettingProvider || '').trim();
      if (!customerId || !provider) {
        throw new CngnBridgeError(400, 'INVALID_BETTING_TARGET', 'customerId and provider are required.');
      }
      const res = await executeBettingInquiry({
        providerId: provider,
        customerId,
      });
      return { customerName: (res as any)?.customerName || (res as any)?.name || undefined };
    }

    return {};
  }

  public async createUtilityIntent(input: CreateCngnUtilityIntentInput): Promise<CngnUtilityIntentRecord> {
    await this.ensureSchema();
    const serviceType = String(input.serviceType || '').toLowerCase().trim() as CngnUtilityCategory;
    if (!CNGN_UTILITY_CATEGORIES.includes(serviceType)) {
      throw new CngnBridgeError(
        400,
        'INVALID_SERVICE_TYPE',
        `serviceType must be one of: ${CNGN_UTILITY_CATEGORIES.join(', ')}.`
      );
    }

    let billAmountNgn = Math.round(Number(input.amountNgn) * 100) / 100;
    if (serviceType === 'data' && input.environment === 'live') {
      const { getUtilityDataPlans } = await import('../../ngn/service/utility-data-plans.service.js');
      const activePlans = await getUtilityDataPlans({ activeOnly: true }).catch(() => []);
      const reqPlanCode = String(input.targetPayload?.planCode || input.targetPayload?.planId || '').trim();
      const reqNet = String(input.targetPayload?.operator || input.targetPayload?.network || '').trim().toLowerCase();
      const matched = reqPlanCode
        ? activePlans.find((pl) => {
            if (reqNet && pl.network.toLowerCase() !== reqNet) return false;
            if (pl.id === reqPlanCode) return true;
            return Object.values(pl.providerPlanCodes || {}).some((code) => String(code) === reqPlanCode);
          })
        : undefined;
      if (!matched) {
        throw new CngnBridgeError(
          400,
          'INVALID_DATA_PLAN',
          activePlans.length === 0
            ? 'No active data plans are configured in Admin Utilities -> Products.'
            : 'Selected data plan is not active or not found in Admin Utilities -> Products.'
        );
      }
      billAmountNgn = Math.round(Number(matched.amountNgn) * 100) / 100;
    }
    if (!Number.isFinite(billAmountNgn) || billAmountNgn <= 0) {
      throw new CngnBridgeError(400, 'INVALID_AMOUNT', 'amountNgn must be a positive number.');
    }

    const bridge = this.getBridge();
    const settings = await bridge.getSettings();

    // Isolated Master cNGN Utilities Kill-Switch (separate from consumer Utilities and cNGN bank payouts)
    if (input.environment === 'live' && !settings.cngnUtilitiesEnabled) {
      throw new CngnBridgeError(
        503,
        'CNGN_UTILITIES_PAUSED',
        'Agentic cNGN Utilities & Bills is currently paused by administration.'
      );
    }

    const catCfg = settings.utilityConfig[serviceType];
    if (input.environment === 'live' && !catCfg.enabled) {
      throw new CngnBridgeError(
        503,
        'CNGN_UTILITY_CATEGORY_PAUSED',
        `Agentic cNGN ${serviceType} payments are currently disabled in Agent Settings.`
      );
    }

    if (billAmountNgn < catCfg.minCngn) {
      throw new CngnBridgeError(
        400,
        'AMOUNT_BELOW_MIN',
        `Minimum cNGN amount for ${serviceType} is ${catCfg.minCngn.toLocaleString()} cNGN.`
      );
    }

    if (billAmountNgn > settings.maxPerTxNgn) {
      throw new CngnBridgeError(
        400,
        'AMOUNT_ABOVE_MAX',
        `Maximum per-transaction amount is ${settings.maxPerTxNgn.toLocaleString()} cNGN.`
      );
    }

    // Live partner KYC Tier check (same as cNGN payout bridge)
    if (input.environment === 'live' && input.partnerKeyId) {
      const partner = await bridge.getPartnerProfile(input.partnerKeyId);
      if (!partner || partner.partnerStatus !== 'active' || partner.kycTier < 1) {
        throw new CngnBridgeError(
          403,
          'PARTNER_KYC_REQUIRED',
          'Live cNGN utilities require an approved Tier 1+ partner profile in Agent Settings.'
        );
      }
    }

    const targetPayload = input.targetPayload && typeof input.targetPayload === 'object' ? input.targetPayload : {};
    const verification = await this.runPreFlightTargetValidation(serviceType, targetPayload, input.environment);

    const feeNgn = catCfg.feeNgn;
    const totalCngn = Math.round((billAmountNgn + feeNgn) * 100) / 100;
    const expectedCngnRaw = BigInt(Math.round(totalCngn * Math.pow(10, CELO_CNGN_DECIMALS))).toString();

    let fraudVerdict = 'allow';
    const evalFraud = this.deps.evaluateFraud || ((p) => fraudClient.evaluate(p));
    try {
      const fr = await evalFraud({
        requestId: input.requestId,
        userId: input.userId || input.partnerKeyId || 'cngn-agent',
        action: `cngn_utility_${serviceType}`,
        amount: totalCngn,
        currency: 'NGN',
        ipAddress: input.ipAddress,
        metadata: { serviceType, agentId: input.agentId, partnerKeyId: input.partnerKeyId },
      } as any);
      fraudVerdict = String(fr?.verdict || 'allow');
      if (fraudVerdict === 'block') {
        throw new CngnBridgeError(403, 'FRAUD_BLOCKED', 'Utility intent blocked by real-time fraud policy.');
      }
    } catch (err: any) {
      if (err instanceof CngnBridgeError) throw err;
      if (totalCngn >= settings.fraudFailClosedThresholdNgn) {
        throw new CngnBridgeError(503, 'FRAUD_ENGINE_UNAVAILABLE', 'Fraud engine check failed for high-value utility intent.');
      }
    }

    const treasuryWallet =
      input.environment === 'sandbox'
        ? (process.env.CELO_CNGN_TREASURY_ADDRESS || process.env.SIVAN_CELO_AGENT_ADDRESS || '0x000000000000000000000000000000000000dEaD')
        : getTreasuryWalletFromEnv();

    const now = Date.now();
    const record: CngnUtilityIntentRecord = {
      id: `cngnu_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      environment: input.environment,
      partnerKeyId: input.partnerKeyId || null,
      userId: input.userId || input.partnerKeyId || 'cngn-agent',
      agentId: input.agentId || null,
      serviceType,
      targetPayload,
      verifiedCustomerName: verification.customerName || null,
      billAmountNgn,
      feeNgn,
      totalCngn,
      expectedCngnRaw,
      receivedCngnRaw: null,
      treasuryWallet,
      status: 'AWAITING_CNGN',
      celoTxHash: null,
      celoLogIndex: null,
      senderWallet: null,
      utilityReceiptRef: null,
      electricityToken: null,
      failureReason: null,
      fraudVerdict,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 15 * 60 * 1000).toISOString(),
      completedAt: null,
    };

    const pool = this.getPool();
    if (!pool) {
      this.memoryIntents.set(record.id, record);
      return { ...record };
    }

    await pool.query(
      `INSERT INTO cngn_utility_intents (
         id, environment, partner_key_id, user_id, agent_id, service_type, target_payload,
         verified_customer_name, bill_amount_ngn, fee_ngn, total_cngn, expected_cngn_raw,
         treasury_wallet, status, fraud_verdict, created_at, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        record.id,
        record.environment,
        record.partnerKeyId,
        record.userId,
        record.agentId,
        record.serviceType,
        JSON.stringify(record.targetPayload),
        record.verifiedCustomerName,
        record.billAmountNgn,
        record.feeNgn,
        record.totalCngn,
        record.expectedCngnRaw,
        record.treasuryWallet,
        record.status,
        record.fraudVerdict,
        record.createdAt,
        record.expiresAt,
      ]
    );
    return record;
  }

  public async getUtilityIntent(id: string): Promise<CngnUtilityIntentRecord | null> {
    await this.ensureSchema();
    const pool = this.getPool();
    if (!pool) {
      const r = this.memoryIntents.get(id);
      return r ? { ...r } : null;
    }
    const res = await pool.query('SELECT * FROM cngn_utility_intents WHERE id = $1', [id]);
    return res.rows[0] ? this.mapRow(res.rows[0]) : null;
  }

  public async listUtilityIntents(limit = 30): Promise<CngnUtilityIntentRecord[]> {
    await this.ensureSchema();
    const safeLimit = Math.min(Math.max(1, Number(limit) || 30), 100);
    const nowMs = Date.now();
    const pool = this.getPool();
    if (!pool) {
      for (const r of this.memoryIntents.values()) {
        if (r.status === 'AWAITING_CNGN' && Date.parse(r.expiresAt) < nowMs) {
          r.status = 'EXPIRED';
        }
      }
      return Array.from(this.memoryIntents.values())
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, safeLimit);
    }
    await pool
      .query(
        `UPDATE cngn_utility_intents
         SET status = 'EXPIRED'
         WHERE status = 'AWAITING_CNGN' AND expires_at < NOW()`
      )
      .catch(() => undefined);
    const res = await pool.query(
      'SELECT * FROM cngn_utility_intents ORDER BY created_at DESC LIMIT $1',
      [safeLimit]
    );
    return res.rows.map((r) => this.mapRow(r));
  }

  private async executeLiveUtilityFulfillment(
    intent: CngnUtilityIntentRecord
  ): Promise<{ receiptRef: string; token?: string; provider?: string }> {
    if (this.deps.fulfillUtility) {
      return this.deps.fulfillUtility(intent);
    }
    await ensureUtilityRoutingLoaded();
    const bridgeSettings = await this.getBridge().getSettings();
    const categoryProvider = bridgeSettings.utilityConfig?.[intent.serviceType]?.provider;
    const preferredProvider =
      categoryProvider && categoryProvider !== 'auto'
        ? categoryProvider
        : bridgeSettings.utilityProvider || 'auto';
    const p = intent.targetPayload || {};
    const rawOp = String(p.operator || p.network || '').trim().toLowerCase();
    const explicitOp = (['mtn', 'airtel', 'glo', '9mobile'].includes(rawOp) ? rawOp : undefined) as any;

    if (intent.serviceType === 'airtime') {
      const phone = normalizeDomesticPhone(String(p.phoneNumber || p.phone || ''));
      const operator = explicitOp || detectTelcoOperator(phone);
      if (!operator) throw new CngnBridgeError(400, 'INVALID_NETWORK', 'Could not detect mobile network operator.');
      const { providerName, result } = await executeForService(
        'airtime',
        'purchaseAirtime',
        (prov) => prov.purchaseAirtime(phone, intent.billAmountNgn, operator, intent.id),
        { costNgn: intent.billAmountNgn, preferredProvider }
      );
      if (result.status === 'failed') {
        throw new Error(result.message || 'Airtime provider failed.');
      }
      return { receiptRef: String(result.reference || intent.id), provider: providerName };
    }

    if (intent.serviceType === 'data') {
      const phone = normalizeDomesticPhone(String(p.phoneNumber || p.phone || ''));
      const operator = explicitOp || detectTelcoOperator(phone);
      if (!operator) throw new CngnBridgeError(400, 'INVALID_NETWORK', 'Could not detect mobile network operator.');
      const rawPlanCode = String(p.planCode || p.planId || '').trim();
      let upstreamPlanCode = rawPlanCode;
      let costNgn = intent.billAmountNgn;
      try {
        const { getUtilityDataPlans } = await import('../../ngn/service/utility-data-plans.service.js');
        const activePlans = await getUtilityDataPlans({ activeOnly: true }).catch(() => []);
        const matched = activePlans.find(
          (pl) =>
            pl.network.toLowerCase() === operator &&
            (pl.id === rawPlanCode || Object.values(pl.providerPlanCodes || {}).some((c) => String(c) === rawPlanCode))
        );
        if (matched) {
          const resolvedProvider =
            preferredProvider && preferredProvider !== 'auto'
              ? preferredProvider
              : (await getPrimaryProviderForService('data')) || '';
          if (resolvedProvider && matched.providerPlanCodes?.[resolvedProvider]) {
            upstreamPlanCode = matched.providerPlanCodes[resolvedProvider];
          }
          if (typeof matched.costPriceNgn === 'number' && matched.costPriceNgn > 0) {
            costNgn = matched.costPriceNgn;
          }
        }
      } catch {
        // fallback to rawPlanCode
      }
      const { providerName, result } = await executeForService(
        'data',
        'purchaseDataBundle',
        (prov) => prov.purchaseDataBundle(phone, upstreamPlanCode, intent.billAmountNgn, operator, intent.id),
        { costNgn, preferredProvider }
      );
      if (result.status === 'failed') {
        throw new Error(result.message || 'Data bundle provider failed.');
      }
      return { receiptRef: String(result.reference || intent.id), provider: providerName };
    }

    if (intent.serviceType === 'electricity') {
      const disco = String(p.disco || p.provider || '').toLowerCase() as any;
      const meterNumber = String(p.meterNumber || p.customerId || '');
      const meterType = String(p.meterType || 'prepaid').toLowerCase() === 'postpaid' ? 'postpaid' : 'prepaid';
      const { providerName, result } = await executeForService(
        'electricity',
        'payElectricityBill',
        (prov) =>
          prov.payElectricityBill(
            meterNumber,
            disco,
            meterType,
            intent.billAmountNgn,
            intent.verifiedCustomerName || undefined,
            intent.id
          ),
        { costNgn: intent.billAmountNgn, preferredProvider }
      );
      if (result.status === 'failed') {
        throw new Error(result.message || 'Electricity provider failed.');
      }
      return { receiptRef: String(result.reference || intent.id), token: result.token, provider: providerName };
    }

    if (intent.serviceType === 'cable') {
      const cableTvType = String(p.provider || p.cableTvType || '');
      const customerId = String(p.smartcardNumber || p.customerId || '');
      const { providerName, result } = await executeForService(
        'cable_tv',
        'payCableTv',
        (prov) => prov.payCableTv(cableTvType, customerId, intent.billAmountNgn, undefined, intent.id),
        { costNgn: intent.billAmountNgn, preferredProvider }
      );
      if (result.status === 'failed') {
        throw new Error(result.message || 'Cable TV provider failed.');
      }
      return { receiptRef: String(result.reference || intent.id), provider: providerName };
    }

    const providerId = String(p.providerId || p.provider || p.bettingProvider || '');
    const customerId = String(p.customerId || '');
    const { providerName, result } = await executeForService(
      'betting',
      'fundBettingWallet',
      (prov) => prov.fundBettingWallet(providerId, customerId, intent.billAmountNgn, undefined, undefined, intent.id),
      { costNgn: intent.billAmountNgn, preferredProvider }
    );
    if (result.status === 'failed') {
      throw new Error(result.message || 'Betting provider failed.');
    }
    return { receiptRef: String(result.reference || intent.id), provider: providerName };
  }

  public async confirmUtilityIntent(intentId: string, celoTxHash: string): Promise<CngnUtilityIntentRecord> {
    await this.ensureSchema();
    const intent = await this.getUtilityIntent(intentId);
    if (!intent) {
      throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'cNGN utility intent not found.');
    }
    if (intent.status !== 'AWAITING_CNGN') {
      throw new CngnBridgeError(409, 'INTENT_ALREADY_PROCESSED', `Utility intent is already in status ${intent.status}.`);
    }
    if (Date.now() > Date.parse(intent.expiresAt)) {
      throw new CngnBridgeError(410, 'INTENT_EXPIRED', 'Utility intent has expired. Please create a new intent.');
    }

    const cleanHash = String(celoTxHash || '').trim();
    if (!/^0x[a-fA-F0-9]{64}$/.test(cleanHash)) {
      throw new CngnBridgeError(400, 'INVALID_TX_HASH', 'celoTxHash must be a valid 32-byte 0x transaction hash.');
    }

    const pool = this.getPool();
    const nowIso = new Date().toISOString();

    if (intent.environment === 'sandbox') {
      const simulated: CngnUtilityIntentRecord = {
        ...intent,
        celoTxHash: cleanHash.toLowerCase(),
        celoLogIndex: 0,
        receivedCngnRaw: intent.expectedCngnRaw,
        status: 'SANDBOX_SIMULATED',
        fulfilledProvider: 'sandbox',
        utilityReceiptRef: `SBX-UTIL-${intent.id}`,
        electricityToken: intent.serviceType === 'electricity' ? '1234-5678-9012-3456-7890' : null,
        completedAt: nowIso,
      };
      if (!pool) {
        this.memoryIntents.set(intent.id, simulated);
      } else {
        await pool.query(
          `UPDATE cngn_utility_intents
           SET celo_tx_hash = $2, celo_log_index = 0, received_cngn_raw = $3,
               status = 'SANDBOX_SIMULATED', utility_receipt_ref = $4, electricity_token = $5,
               fulfilled_provider = 'sandbox', completed_at = NOW()
           WHERE id = $1`,
          [intent.id, simulated.celoTxHash, simulated.receivedCngnRaw, simulated.utilityReceiptRef, simulated.electricityToken]
        );
      }
      return simulated;
    }

    // LIVE MODE: 8-point Celo Mainnet verification + shared cross-endpoint replay lock
    const bridge = this.getBridge();
    const verified = await bridge.verifyOnChainCngnTransfer({
      celoTxHash: cleanHash,
      createdAt: intent.createdAt,
      treasuryWallet: intent.treasuryWallet,
      expectedCngnRaw: intent.expectedCngnRaw,
      partnerKeyId: intent.partnerKeyId,
    });

    // Atomic cross-endpoint lock (blocks replay across both /payout-intents and /utility-intents)
    await bridge.acquireCrossEndpointTxLock(verified.txHashLower, verified.logIndex, 'utility', intent.id);

    // Atomic intent state lock: AWAITING_CNGN -> CNGN_VERIFIED
    if (!pool) {
      const mem = this.memoryIntents.get(intent.id);
      if (!mem || mem.status !== 'AWAITING_CNGN') {
        throw new CngnBridgeError(409, 'INTENT_ALREADY_CLAIMED', 'Utility intent was already claimed by another request.');
      }
      mem.celoTxHash = verified.txHashLower;
      mem.celoLogIndex = verified.logIndex;
      mem.senderWallet = verified.from;
      mem.receivedCngnRaw = verified.valueRaw;
      mem.status = 'CNGN_VERIFIED';
    } else {
      const lockRes = await pool.query(
        `UPDATE cngn_utility_intents
         SET celo_tx_hash = $2, celo_log_index = $3, sender_wallet = $4,
             received_cngn_raw = $5, status = 'CNGN_VERIFIED'
         WHERE id = $1 AND status = 'AWAITING_CNGN'
         RETURNING id`,
        [intent.id, verified.txHashLower, verified.logIndex, verified.from, verified.valueRaw]
      );
      if (lockRes.rowCount !== 1) {
        throw new CngnBridgeError(409, 'INTENT_ALREADY_CLAIMED', 'Utility intent was already claimed by another request.');
      }
    }

    // Execute utility fulfillment directly via UtilityProviderRegistry (Nomba / 9PSB / VTpass failover)
    try {
      const fulfillment = await this.executeLiveUtilityFulfillment(intent);
      if (this.deps.creditUserNgn) {
        await this.deps.creditUserNgn({
          userId: intent.userId,
          amountNgn: intent.billAmountNgn,
          intentId: intent.id,
          serviceType: intent.serviceType,
        });
      }
      if (!pool) {
        const mem = this.memoryIntents.get(intent.id)!;
        mem.status = 'COMPLETED';
        mem.fulfilledProvider = fulfillment.provider || null;
        mem.utilityReceiptRef = fulfillment.receiptRef;
        mem.electricityToken = fulfillment.token || null;
        mem.completedAt = new Date().toISOString();
        return { ...mem };
      }
      await pool.query(
        `UPDATE cngn_utility_intents
         SET status = 'COMPLETED', utility_receipt_ref = $2, electricity_token = $3,
             fulfilled_provider = $4, completed_at = NOW()
         WHERE id = $1`,
        [intent.id, fulfillment.receiptRef, fulfillment.token || null, fulfillment.provider || null]
      );
      return (await this.getUtilityIntent(intent.id))!;
    } catch (err: any) {
      const reason = err?.message || 'Utility provider rejected request.';

      // Preserve legacy creditUserNgn mock path ONLY when creditUserNgn is explicitly injected without refundBroadcaster
      if (this.deps.creditUserNgn && !this.deps.refundBroadcaster) {
        await this.deps.creditUserNgn({
          userId: intent.userId,
          amountNgn: intent.billAmountNgn,
          intentId: intent.id,
          serviceType: intent.serviceType,
        });
        if (!pool) {
          const mem = this.memoryIntents.get(intent.id)!;
          mem.status = 'FAILED_REFUNDED_TO_NGN_BALANCE';
          mem.failureReason = reason;
          return { ...mem };
        }
        await pool.query(
          `UPDATE cngn_utility_intents
           SET status = 'FAILED_REFUNDED_TO_NGN_BALANCE', failure_reason = $2
           WHERE id = $1`,
          [intent.id, reason]
        );
        return (await this.getUtilityIntent(intent.id))!;
      }

      if (!pool) {
        const mem = this.memoryIntents.get(intent.id)!;
        mem.status = 'FAILED_REFUND_PENDING';
        mem.failureReason = reason;
      } else {
        await pool.query(
          `UPDATE cngn_utility_intents
           SET status = 'FAILED_REFUND_PENDING', failure_reason = $2
           WHERE id = $1`,
          [intent.id, reason]
        );
      }

      return await this.refundFailedUtilityOnChain(intent.id);
    }
  }

  /**
   * Exact full-amount on-chain cNGN refund to the verified senderWallet.
   * Never issues partial refunds.
   */
  public async refundFailedUtilityOnChain(intentId: string): Promise<CngnUtilityIntentRecord> {
    await this.ensureSchema();
    const pool = this.getPool();
    const broadcaster = this.deps.refundBroadcaster || executeExactCngnOnChainRefund;

    if (!pool) {
      const mem = this.memoryIntents.get(intentId);
      if (!mem) throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'Utility intent not found.');
      if (mem.environment !== 'live' || !['FAILED_REFUND_PENDING', 'FAILED_REFUNDED_ON_CHAIN'].includes(mem.status)) {
        return { ...mem };
      }
      if (mem.refundStatus === 'LOCKED' || mem.refundStatus === 'REFUNDED') {
        return { ...mem };
      }
      if (!mem.senderWallet || !mem.receivedCngnRaw) {
        mem.refundStatus = 'FAILED';
        mem.refundError = 'Missing verified senderWallet or receivedCngnRaw.';
        return { ...mem };
      }
      mem.refundStatus = 'LOCKED';
      const result = await broadcaster({
        intentId: mem.id,
        senderWallet: mem.senderWallet,
        receivedCngnRaw: mem.receivedCngnRaw,
      });
      mem.refundStatus = result.outcome;
      mem.refundAmountRaw = result.amountRaw;
      mem.refundTxHash = result.txHash || null;
      mem.refundError = result.error || null;
      if (result.outcome === 'REFUNDED') {
        mem.status = 'FAILED_REFUNDED_ON_CHAIN';
        mem.refundedAt = new Date().toISOString();
      }
      return { ...mem };
    }

    const lockRes = await pool.query(
      `UPDATE cngn_utility_intents
       SET refund_status = 'LOCKED', refund_error = NULL
       WHERE id = $1
         AND environment = 'live'
         AND status IN ('FAILED_REFUND_PENDING', 'FAILED_REFUNDED_TO_NGN_BALANCE')
         AND COALESCE(refund_status, 'NONE') IN ('NONE', 'FAILED', 'PENDING_TOPUP')
       RETURNING *`,
      [intentId]
    );
    if (lockRes.rowCount === 0) {
      const existing = await this.getUtilityIntent(intentId);
      if (!existing) throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'Utility intent not found.');
      return existing;
    }

    const locked = this.mapRow(lockRes.rows[0]);
    if (!locked.senderWallet || !locked.receivedCngnRaw) {
      const errRes = await pool.query(
        `UPDATE cngn_utility_intents
         SET refund_status = 'FAILED', refund_error = $2
         WHERE id = $1
         RETURNING *`,
        [intentId, 'Missing verified senderWallet or receivedCngnRaw.']
      );
      return this.mapRow(errRes.rows[0]);
    }

    const result = await broadcaster({
      intentId: locked.id,
      senderWallet: locked.senderWallet,
      receivedCngnRaw: locked.receivedCngnRaw,
    });

    const finalRes = await pool.query(
      `UPDATE cngn_utility_intents
       SET status = CASE WHEN $2 = 'REFUNDED' THEN 'FAILED_REFUNDED_ON_CHAIN' ELSE status END,
           refund_status = $2,
           refund_tx_hash = COALESCE($3, refund_tx_hash),
           refund_amount_raw = $4,
           refund_error = $5,
           refunded_at = CASE WHEN $2 = 'REFUNDED' THEN NOW() ELSE refunded_at END
       WHERE id = $1
       RETURNING *`,
      [intentId, result.outcome, result.txHash || null, result.amountRaw, result.error || null]
    );
    return this.mapRow(finalRes.rows[0]);
  }
}

export const cngnUtilitiesService = new CngnUtilitiesService();
export { CELO_CNGN_MAINNET };
