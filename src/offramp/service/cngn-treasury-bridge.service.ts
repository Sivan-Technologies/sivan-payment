import crypto from 'node:crypto';
import type pg from 'pg';
import { db } from '../../database/json-database.js';
import { getBankingRailAdapter } from '../../banking-rail/banking-rail-registry.js';
import type { IBankingRailAdapter } from '../../banking-rail/banking-rail.adapter.js';
import { CELO_CNGN_MAINNET, CELO_CNGN_DECIMALS, celoRpc } from '../../wallets/celo/celo-rpc.js';
import { resolvePaystackBankAccount } from '../../ngn/service/paystack-outbound-transfer.service.js';
import { fraudClient, type FraudEvaluationResult } from '../../security/fraud-client.js';
import {
  executeExactCngnOnChainRefund,
  type CngnRefundStatus,
  type ExactCngnRefundParams,
  type ExactCngnRefundResult,
} from './cngn-refund.service.js';

export const ERC20_TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

export type CngnIntentStatus =
  | 'AWAITING_CNGN'
  | 'CNGN_VERIFIED'
  | 'PAYOUT_DISPATCHING'
  | 'PAYOUT_PENDING_CONFIRMATION'
  | 'PAYOUT_UNKNOWN'
  | 'COMPLETED'
  | 'PAYOUT_FAILED'
  | 'PAYOUT_REVERSED'
  | 'EXPIRED'
  | 'SANDBOX_SIMULATED';

export type CngnRoutingMode = 'single' | 'multi';

export type CngnUtilityCategory = 'airtime' | 'data' | 'electricity' | 'cable' | 'betting';

export interface CngnUtilityCategoryConfig {
  enabled: boolean;
  feeNgn: number;
  minCngn: number;
  provider?: CngnUtilityProviderMode;
}

export type CngnUtilitiesConfig = Record<CngnUtilityCategory, CngnUtilityCategoryConfig>;

export const ALLOWED_PAYOUT_PROVIDERS = ['nomba', '9psb', 'paystack'] as const;
export const ALLOWED_UTILITY_PROVIDERS = ['auto', 'nomba', '9psb', 'smeapi', 'paystack'] as const;
export type CngnUtilityProviderMode = (typeof ALLOWED_UTILITY_PROVIDERS)[number];

export const CNGN_UTILITY_CATEGORIES: readonly CngnUtilityCategory[] = [
  'airtime',
  'data',
  'electricity',
  'cable',
  'betting',
] as const;

export function defaultCngnUtilityConfig(): CngnUtilitiesConfig {
  return {
    airtime: { enabled: true, feeNgn: 0, minCngn: 100, provider: 'auto' },
    data: { enabled: true, feeNgn: 0, minCngn: 100, provider: 'auto' },
    electricity: { enabled: true, feeNgn: 100, minCngn: 1000, provider: 'auto' },
    cable: { enabled: true, feeNgn: 100, minCngn: 1000, provider: 'auto' },
    betting: { enabled: true, feeNgn: 100, minCngn: 1000, provider: 'auto' },
  };
}

export function normalizeCngnUtilityConfig(raw: unknown): CngnUtilitiesConfig {
  const defaults = defaultCngnUtilityConfig();
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const out = { ...defaults };
  for (const cat of CNGN_UTILITY_CATEGORIES) {
    const entry = obj[cat];
    if (entry && typeof entry === 'object') {
      const feeNgn = Number(entry.feeNgn);
      const minCngn = Number(entry.minCngn);
      const rawProv = String(entry.provider || 'auto').toLowerCase().trim();
      const provider = (ALLOWED_UTILITY_PROVIDERS.includes(rawProv as any) ? rawProv : 'auto') as CngnUtilityProviderMode;
      out[cat] = {
        enabled: typeof entry.enabled === 'boolean' ? entry.enabled : defaults[cat].enabled,
        feeNgn: Number.isFinite(feeNgn) && feeNgn >= 0 ? Math.round(feeNgn * 100) / 100 : defaults[cat].feeNgn,
        minCngn: Number.isFinite(minCngn) && minCngn >= 50 ? Math.round(minCngn * 100) / 100 : defaults[cat].minCngn,
        provider,
      };
    }
  }
  return out;
}

export interface CngnBridgeSettings {
  bridgeEnabled: boolean;
  cngnUtilitiesEnabled: boolean;
  utilityProvider: CngnUtilityProviderMode;
  utilityConfig: CngnUtilitiesConfig;
  routingMode: CngnRoutingMode;
  activePayoutProvider: string;
  providerPriority: string[];
  lowFloatPauseNgn: number;
  minPerTxNgn: number;
  maxPerTxNgn: number;
  dailyGlobalCapNgn: number;
  defaultPartnerDailyCapNgn: number;
  perRecipient24hCapNgn: number;
  feeTier1Ngn: number; // 2,000 - 10,000 NGN
  feeTier2Ngn: number; // 10,001 - 30,000 NGN
  feeTier3Ngn: number; // 30,001 - 50,000 NGN
  fraudFailClosedThresholdNgn: number;
  updatedBy: string;
  updatedAt: string;
}

export interface CngnPartnerKycProfile {
  partnerKeyId: string;
  developerName: string;
  projectName: string;
  kycTier: 0 | 1 | 2;
  selfNullifierHash?: string | null;
  hostedKycRefId?: string | null;
  approvedWallets: string[];
  dailyCapNgn: number;
  partnerStatus: 'pending' | 'active' | 'suspended';
  useCaseSummary?: string | null;
  approvalMessage?: string | null;
  approvedBy?: string | null;
  updatedAt: string;
}

export interface CngnPayoutIntentRecord {
  id: string;
  environment: 'sandbox' | 'live';
  userId?: string | null;
  partnerKeyId?: string | null;
  agentId?: string | null;
  serviceAgreementId?: string | null;
  merchantTxRef: string;
  celoTxHash?: string | null;
  celoLogIndex?: number | null;
  senderWallet?: string | null;
  treasuryWallet: string;
  expectedCngnRaw: string; // BigInt serialized as string
  receivedCngnRaw?: string | null;
  grossNgn: number;
  unifiedFeeNgn: number;
  netPayoutNgn: number;
  bankCode: string;
  bankName?: string | null;
  accountNumber: string;
  accountName: string;
  status: CngnIntentStatus;
  dispatchedProvider?: string | null;
  providerReference?: string | null;
  fraudEvaluationId?: string | null;
  fraudVerdict?: string | null;
  refundStatus?: CngnRefundStatus;
  refundTxHash?: string | null;
  refundAmountRaw?: string | null;
  refundError?: string | null;
  refundedAt?: string | null;
  createdAt: string;
  expiresAt: string;
  verifiedAt?: string | null;
  completedAt?: string | null;
}

export interface CreateCngnIntentInput {
  requestId?: string;
  environment: 'sandbox' | 'live';
  partnerKeyId?: string;
  userId?: string;
  agentId?: string;
  serviceAgreementId?: string;
  cngnAmount: number;
  bankCode?: string;
  bankName?: string;
  accountNumber: string;
  senderWallet?: string;
  ipAddress?: string;
}

export interface BankDirectoryEntry {
  code: string;
  name: string;
  aliases?: string[];
}

// Canonical Nigerian bank directory aliases for clean bankName -> bankCode resolution
const CANONICAL_NIGERIAN_BANKS: BankDirectoryEntry[] = [
  { code: '044', name: 'Access Bank', aliases: ['access', 'access bank'] },
  { code: '058', name: 'Guaranty Trust Bank', aliases: ['gtb', 'gtbank', 'guaranty trust'] },
  { code: '057', name: 'Zenith Bank', aliases: ['zenith', 'zenith bank'] },
  { code: '033', name: 'United Bank for Africa', aliases: ['uba', 'united bank for africa'] },
  { code: '011', name: 'First Bank of Nigeria', aliases: ['first bank', 'firstbank', 'fbn'] },
  { code: '214', name: 'First City Monument Bank', aliases: ['fcmb', 'first city monument bank'] },
  { code: '070', name: 'Fidelity Bank', aliases: ['fidelity', 'fidelity bank'] },
  { code: '035', name: 'Wema Bank', aliases: ['wema', 'alat', 'wema bank'] },
  { code: '232', name: 'Sterling Bank', aliases: ['sterling', 'sterling bank'] },
  { code: '221', name: 'Stanbic IBTC Bank', aliases: ['stanbic', 'stanbic ibtc'] },
  { code: '032', name: 'Union Bank of Nigeria', aliases: ['union', 'union bank'] },
  { code: '050', name: 'Ecobank Nigeria', aliases: ['ecobank'] },
  { code: '999992', name: 'OPay', aliases: ['opay', 'paycom'] },
  { code: '999991', name: 'PalmPay', aliases: ['palmpay', 'palm pay'] },
  { code: '50211', name: 'Kuda Microfinance Bank', aliases: ['kuda', 'kuda bank', 'kuda mfb'] },
  { code: '50515', name: 'Moniepoint Microfinance Bank', aliases: ['moniepoint', 'moniepoint mfb'] },
];

export class CngnBridgeError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'CngnBridgeError';
  }
}

export interface CngnBridgeDeps {
  useMemoryStore?: boolean;
  rpcCall?: <T = any>(method: string, params: unknown[]) => Promise<T>;
  resolveAccount?: (bankCode: string, accountNumber: string) => Promise<{ accountNumber: string; accountName: string; bankCode: string }>;
  getAdapter?: (providerName?: string) => IBankingRailAdapter;
  evaluateFraud?: (input: Parameters<typeof fraudClient.evaluate>[0]) => Promise<FraudEvaluationResult>;
  getAvailableFloatNgn?: (providerName: string) => Promise<number | null>;
  refundBroadcaster?: (params: ExactCngnRefundParams) => Promise<ExactCngnRefundResult>;
}

function normalizeProviderPriority(list: unknown, fallbackPrimary: string): string[] {
  const allowed = new Set<string>(ALLOWED_PAYOUT_PROVIDERS);
  const raw = Array.isArray(list) ? list : [];
  const cleaned: string[] = [];
  for (const item of raw) {
    const p = String(item || '').toLowerCase().trim();
    if (allowed.has(p) && !cleaned.includes(p)) cleaned.push(p);
  }
  if (cleaned.length > 0) return cleaned;
  const primary = allowed.has(fallbackPrimary) ? fallbackPrimary : 'nomba';
  return primary === 'nomba' ? ['nomba', '9psb'] : [primary, 'nomba'];
}

function defaultSettingsFromEnv(): CngnBridgeSettings {
  const primary = (process.env.BANKING_RAIL_PROVIDER || 'nomba').toLowerCase().trim();
  return {
    bridgeEnabled: String(process.env.CNGN_TREASURY_BRIDGE_ENABLED || 'false').toLowerCase() === 'true',
    cngnUtilitiesEnabled: String(process.env.CNGN_UTILITIES_ENABLED || 'false').toLowerCase() === 'true',
    utilityProvider: 'auto',
    utilityConfig: defaultCngnUtilityConfig(),
    routingMode: 'single',
    activePayoutProvider: primary,
    providerPriority: normalizeProviderPriority(undefined, primary),
    lowFloatPauseNgn: Number(process.env.CNGN_BRIDGE_MIN_FLOAT_NGN || 10000),
    minPerTxNgn: Number(process.env.CNGN_BRIDGE_MIN_PER_TX_NGN || 2000),
    maxPerTxNgn: Number(process.env.CNGN_BRIDGE_MAX_PER_TX_NGN || 50000),
    dailyGlobalCapNgn: Number(process.env.CNGN_BRIDGE_DAILY_CAP_NGN || 200000),
    defaultPartnerDailyCapNgn: Number(process.env.CNGN_BRIDGE_PARTNER_DAILY_CAP_NGN || 100000),
    perRecipient24hCapNgn: Number(process.env.CNGN_BRIDGE_RECIPIENT_24H_CAP_NGN || 100000),
    feeTier1Ngn: Number(process.env.CNGN_BRIDGE_FEE_TIER1_NGN || 150),
    feeTier2Ngn: Number(process.env.CNGN_BRIDGE_FEE_TIER2_NGN || 250),
    feeTier3Ngn: Number(process.env.CNGN_BRIDGE_FEE_TIER3_NGN || 350),
    fraudFailClosedThresholdNgn: Number(process.env.CNGN_BRIDGE_FRAUD_FAIL_CLOSED_NGN || 10000),
    updatedBy: 'env-seed',
    updatedAt: new Date().toISOString(),
  };
}

export class CngnTreasuryBridgeService {
  private schemaReady = false;
  private memorySettings: CngnBridgeSettings | null = null;
  private memoryIntents = new Map<string, CngnPayoutIntentRecord>();
  private memoryTxLocks = new Set<string>();
  private memoryPartners = new Map<string, CngnPartnerKycProfile>();
  private deps: CngnBridgeDeps;

  constructor(deps: CngnBridgeDeps = {}) {
    this.deps = deps;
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
    const pool = this.getPool();
    if (!pool) {
      this.schemaReady = true;
      return;
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS cngn_bridge_settings (
        id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        bridge_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        routing_mode TEXT NOT NULL DEFAULT 'single',
        active_payout_provider TEXT NOT NULL DEFAULT 'nomba',
        provider_priority TEXT[] NOT NULL DEFAULT ARRAY['nomba','9psb'],
        low_float_pause_ngn NUMERIC(18,2) NOT NULL DEFAULT 10000,
        min_per_tx_ngn NUMERIC(18,2) NOT NULL DEFAULT 2000,
        max_per_tx_ngn NUMERIC(18,2) NOT NULL DEFAULT 50000,
        daily_global_cap_ngn NUMERIC(18,2) NOT NULL DEFAULT 200000,
        default_partner_daily_cap_ngn NUMERIC(18,2) NOT NULL DEFAULT 100000,
        per_recipient_24h_cap_ngn NUMERIC(18,2) NOT NULL DEFAULT 100000,
        fee_tier_1_ngn NUMERIC(18,2) NOT NULL DEFAULT 150,
        fee_tier_2_ngn NUMERIC(18,2) NOT NULL DEFAULT 250,
        fee_tier_3_ngn NUMERIC(18,2) NOT NULL DEFAULT 350,
        fraud_fail_closed_threshold_ngn NUMERIC(18,2) NOT NULL DEFAULT 10000,
        updated_by TEXT NOT NULL DEFAULT 'env-seed',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE cngn_bridge_settings
        ADD COLUMN IF NOT EXISTS routing_mode TEXT NOT NULL DEFAULT 'single';
      ALTER TABLE cngn_bridge_settings
        ADD COLUMN IF NOT EXISTS provider_priority TEXT[] NOT NULL DEFAULT ARRAY['nomba','9psb'];
      ALTER TABLE cngn_bridge_settings
        ADD COLUMN IF NOT EXISTS cngn_utilities_enabled BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE cngn_bridge_settings
        ADD COLUMN IF NOT EXISTS utility_config JSONB;
      ALTER TABLE cngn_bridge_settings
        ADD COLUMN IF NOT EXISTS utility_provider TEXT NOT NULL DEFAULT 'auto';

      CREATE TABLE IF NOT EXISTS cngn_redeemed_tx_locks (
        tx_hash_lower TEXT NOT NULL,
        log_index INTEGER NOT NULL,
        intent_type TEXT NOT NULL,
        intent_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (tx_hash_lower, log_index)
      );

      CREATE TABLE IF NOT EXISTS cngn_partner_kyc_profiles (
        partner_key_id TEXT PRIMARY KEY,
        developer_name TEXT NOT NULL,
        project_name TEXT NOT NULL DEFAULT '',
        kyc_tier INTEGER NOT NULL DEFAULT 0,
        self_nullifier_hash TEXT,
        hosted_kyc_ref_id TEXT,
        approved_wallets TEXT[] NOT NULL DEFAULT '{}',
        daily_cap_ngn NUMERIC(18,2) NOT NULL DEFAULT 100000,
        partner_status TEXT NOT NULL DEFAULT 'pending',
        use_case_summary TEXT,
        approval_message TEXT,
        approved_by TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE cngn_partner_kyc_profiles ADD COLUMN IF NOT EXISTS approval_message TEXT;

      CREATE TABLE IF NOT EXISTS cngn_treasury_payout_intents (
        id TEXT PRIMARY KEY,
        environment TEXT NOT NULL,
        user_id TEXT,
        partner_key_id TEXT,
        agent_id TEXT,
        service_agreement_id TEXT,
        merchant_tx_ref TEXT UNIQUE NOT NULL,
        celo_tx_hash TEXT,
        celo_log_index INTEGER,
        sender_wallet TEXT,
        treasury_wallet TEXT NOT NULL,
        expected_cngn_raw BIGINT NOT NULL,
        received_cngn_raw BIGINT,
        gross_ngn NUMERIC(18,2) NOT NULL,
        unified_fee_ngn NUMERIC(18,2) NOT NULL,
        net_payout_ngn NUMERIC(18,2) NOT NULL,
        bank_code TEXT NOT NULL,
        bank_name TEXT,
        account_number TEXT NOT NULL,
        account_name TEXT NOT NULL,
        status TEXT NOT NULL,
        dispatched_provider TEXT,
        provider_reference TEXT,
        fraud_evaluation_id TEXT,
        fraud_verdict TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        verified_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_cngn_intents_tx_log_unique
        ON cngn_treasury_payout_intents (LOWER(celo_tx_hash), celo_log_index)
        WHERE celo_tx_hash IS NOT NULL;

      CREATE INDEX IF NOT EXISTS idx_cngn_intents_status_created
        ON cngn_treasury_payout_intents (status, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_cngn_intents_nuban_created
        ON cngn_treasury_payout_intents (account_number, created_at DESC);

      ALTER TABLE cngn_treasury_payout_intents
        ADD COLUMN IF NOT EXISTS refund_status TEXT NOT NULL DEFAULT 'NONE';
      ALTER TABLE cngn_treasury_payout_intents
        ADD COLUMN IF NOT EXISTS refund_tx_hash TEXT;
      ALTER TABLE cngn_treasury_payout_intents
        ADD COLUMN IF NOT EXISTS refund_amount_raw TEXT;
      ALTER TABLE cngn_treasury_payout_intents
        ADD COLUMN IF NOT EXISTS refund_error TEXT;
      ALTER TABLE cngn_treasury_payout_intents
        ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
    `);

    const seed = defaultSettingsFromEnv();
    await pool.query(
      `INSERT INTO cngn_bridge_settings (
         id, bridge_enabled, active_payout_provider, low_float_pause_ngn,
         min_per_tx_ngn, max_per_tx_ngn, daily_global_cap_ngn,
         default_partner_daily_cap_ngn, per_recipient_24h_cap_ngn,
         fee_tier_1_ngn, fee_tier_2_ngn, fee_tier_3_ngn,
         fraud_fail_closed_threshold_ngn, updated_by
       ) VALUES (1, $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (id) DO NOTHING`,
      [
        seed.bridgeEnabled,
        seed.activePayoutProvider,
        seed.lowFloatPauseNgn,
        seed.minPerTxNgn,
        seed.maxPerTxNgn,
        seed.dailyGlobalCapNgn,
        seed.defaultPartnerDailyCapNgn,
        seed.perRecipient24hCapNgn,
        seed.feeTier1Ngn,
        seed.feeTier2Ngn,
        seed.feeTier3Ngn,
        seed.fraudFailClosedThresholdNgn,
        seed.updatedBy,
      ]
    );

    this.schemaReady = true;
  }

  public async getSettings(): Promise<CngnBridgeSettings> {
    await this.ensureSchema();
    const pool = this.getPool();
    if (!pool) {
      if (!this.memorySettings) this.memorySettings = defaultSettingsFromEnv();
      return { ...this.memorySettings };
    }

    const res = await pool.query('SELECT * FROM cngn_bridge_settings WHERE id = 1');
    const r = res.rows[0];
    if (!r) return defaultSettingsFromEnv();
    const activeProvider = String(r.active_payout_provider || 'nomba').toLowerCase().trim();
    const routingMode: CngnRoutingMode =
      String(r.routing_mode || 'single').toLowerCase() === 'multi' ? 'multi' : 'single';
    return {
      bridgeEnabled: Boolean(r.bridge_enabled),
      cngnUtilitiesEnabled: Boolean(r.cngn_utilities_enabled),
      utilityProvider: (ALLOWED_UTILITY_PROVIDERS.includes(String(r.utility_provider || 'auto').toLowerCase().trim() as any)
        ? String(r.utility_provider || 'auto').toLowerCase().trim()
        : 'auto') as CngnUtilityProviderMode,
      utilityConfig: normalizeCngnUtilityConfig(r.utility_config),
      routingMode,
      activePayoutProvider: activeProvider,
      providerPriority: normalizeProviderPriority(r.provider_priority, activeProvider),
      lowFloatPauseNgn: Number(r.low_float_pause_ngn),
      minPerTxNgn: Number(r.min_per_tx_ngn),
      maxPerTxNgn: Number(r.max_per_tx_ngn),
      dailyGlobalCapNgn: Number(r.daily_global_cap_ngn),
      defaultPartnerDailyCapNgn: Number(r.default_partner_daily_cap_ngn),
      perRecipient24hCapNgn: Number(r.per_recipient_24h_cap_ngn),
      feeTier1Ngn: Number(r.fee_tier_1_ngn),
      feeTier2Ngn: Number(r.fee_tier_2_ngn),
      feeTier3Ngn: Number(r.fee_tier_3_ngn),
      fraudFailClosedThresholdNgn: Number(r.fraud_fail_closed_threshold_ngn),
      updatedBy: String(r.updated_by),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  public async updateSettings(
    patch: Partial<Omit<CngnBridgeSettings, 'updatedAt'>>,
    updatedBy: string
  ): Promise<CngnBridgeSettings> {
    await this.ensureSchema();
    const current = await this.getSettings();
    const rawRoutingMode = patch.routingMode ?? current.routingMode;
    const routingMode: CngnRoutingMode = rawRoutingMode === 'multi' ? 'multi' : 'single';
    const activePayoutProvider = String(patch.activePayoutProvider ?? current.activePayoutProvider)
      .toLowerCase()
      .trim();
    const providerPriority = normalizeProviderPriority(
      patch.providerPriority ?? current.providerPriority,
      activePayoutProvider
    );

    const utilityConfig = normalizeCngnUtilityConfig(
      patch.utilityConfig !== undefined
        ? { ...current.utilityConfig, ...patch.utilityConfig }
        : current.utilityConfig
    );

    const rawUtilityProvider = String(patch.utilityProvider ?? current.utilityProvider ?? 'auto')
      .toLowerCase()
      .trim();
    if (!ALLOWED_UTILITY_PROVIDERS.includes(rawUtilityProvider as any)) {
      throw new CngnBridgeError(
        400,
        'INVALID_UTILITY_PROVIDER',
        `utilityProvider must be one of: ${ALLOWED_UTILITY_PROVIDERS.join(', ')}.`
      );
    }

    const next: CngnBridgeSettings = {
      ...current,
      ...patch,
      cngnUtilitiesEnabled:
        typeof patch.cngnUtilitiesEnabled === 'boolean'
          ? patch.cngnUtilitiesEnabled
          : current.cngnUtilitiesEnabled,
      utilityProvider: rawUtilityProvider as CngnUtilityProviderMode,
      utilityConfig,
      routingMode,
      activePayoutProvider,
      providerPriority,
      updatedBy,
      updatedAt: new Date().toISOString(),
    };

    if (next.minPerTxNgn <= 0 || next.maxPerTxNgn < next.minPerTxNgn) {
      throw new CngnBridgeError(400, 'INVALID_LIMITS', 'minPerTxNgn must be positive and <= maxPerTxNgn.');
    }
    if (next.feeTier1Ngn < 0 || next.feeTier2Ngn < 0 || next.feeTier3Ngn < 0) {
      throw new CngnBridgeError(400, 'INVALID_FEES', 'Fee tiers must be non-negative.');
    }
    if (!ALLOWED_PAYOUT_PROVIDERS.includes(next.activePayoutProvider as any)) {
      throw new CngnBridgeError(
        400,
        'INVALID_PROVIDER',
        `activePayoutProvider must be one of: ${ALLOWED_PAYOUT_PROVIDERS.join(', ')}.`
      );
    }

    const pool = this.getPool();
    if (!pool) {
      this.memorySettings = next;
      return { ...next };
    }

    await pool.query(
      `UPDATE cngn_bridge_settings SET
        bridge_enabled = $1,
        routing_mode = $2,
        active_payout_provider = $3,
        provider_priority = $4,
        low_float_pause_ngn = $5,
        min_per_tx_ngn = $6,
        max_per_tx_ngn = $7,
        daily_global_cap_ngn = $8,
        default_partner_daily_cap_ngn = $9,
        per_recipient_24h_cap_ngn = $10,
        fee_tier_1_ngn = $11,
        fee_tier_2_ngn = $12,
        fee_tier_3_ngn = $13,
        fraud_fail_closed_threshold_ngn = $14,
        updated_by = $15,
        cngn_utilities_enabled = $16,
        utility_config = $17::jsonb,
        utility_provider = $18,
        updated_at = NOW()
      WHERE id = 1`,
      [
        next.bridgeEnabled,
        next.routingMode,
        next.activePayoutProvider,
        next.providerPriority,
        next.lowFloatPauseNgn,
        next.minPerTxNgn,
        next.maxPerTxNgn,
        next.dailyGlobalCapNgn,
        next.defaultPartnerDailyCapNgn,
        next.perRecipient24hCapNgn,
        next.feeTier1Ngn,
        next.feeTier2Ngn,
        next.feeTier3Ngn,
        next.fraudFailClosedThresholdNgn,
        updatedBy,
        next.cngnUtilitiesEnabled,
        JSON.stringify(next.utilityConfig),
        next.utilityProvider,
      ]
    );
    return this.getSettings();
  }

  /**
   * Pre-dispatch payout rail selection.
   * - single: pins strictly to activePayoutProvider and enforces its float floor.
   * - multi: picks the highest-priority rail in providerPriority that is available and above lowFloatPauseNgn.
   * NEVER used for post-dispatch timeout failover (anti-double-payout invariant).
   */
  public async selectPayoutProvider(settings: CngnBridgeSettings, requiredNetNgn: number): Promise<string> {
    const adapterLookup = this.deps.getAdapter || getBankingRailAdapter;
    const candidates =
      settings.routingMode === 'multi'
        ? normalizeProviderPriority(settings.providerPriority, settings.activePayoutProvider)
        : [settings.activePayoutProvider];

    for (const candidate of candidates) {
      try {
        adapterLookup(candidate);
      } catch {
        if (settings.routingMode === 'single') {
          throw new CngnBridgeError(503, 'PROVIDER_UNAVAILABLE', `Configured payout rail "${candidate}" is unavailable.`);
        }
        continue;
      }

      if (this.deps.getAvailableFloatNgn) {
        const availableFloat = await this.deps.getAvailableFloatNgn(candidate);
        if (availableFloat !== null && availableFloat < requiredNetNgn + settings.lowFloatPauseNgn) {
          if (settings.routingMode === 'single') {
            throw new CngnBridgeError(
              503,
              'LOW_FLOAT_PAUSED',
              'Settlement float is below safety threshold. Payouts temporarily paused.'
            );
          }
          continue;
        }
      }

      return candidate;
    }

    throw new CngnBridgeError(
      503,
      'LOW_FLOAT_PAUSED',
      'No enabled payout rail has sufficient settlement float above safety threshold.'
    );
  }

  public calculateUnifiedFee(grossNgn: number, settings: CngnBridgeSettings): number {
    if (grossNgn <= 10000) return settings.feeTier1Ngn;
    if (grossNgn <= 30000) return settings.feeTier2Ngn;
    return settings.feeTier3Ngn;
  }

  /**
   * Resolves either bankCode or bankName against the canonical Nigerian bank directory.
   * Never guesses when bankName is ambiguous; throws 400 AMBIGUOUS_BANK_NAME with choices.
   */
  public resolveBankIdentifier(bankCode?: string, bankName?: string): { bankCode: string; bankName: string } {
    const cleanCode = (bankCode || '').trim();
    const cleanName = (bankName || '').trim();

    if (cleanCode) {
      const byCode = CANONICAL_NIGERIAN_BANKS.find((b) => b.code === cleanCode);
      return { bankCode: cleanCode, bankName: byCode?.name || cleanName || cleanCode };
    }

    if (!cleanName) {
      throw new CngnBridgeError(400, 'MISSING_BANK', 'Either bankCode or bankName is required.');
    }

    const q = cleanName.toLowerCase();
    const exact = CANONICAL_NIGERIAN_BANKS.filter(
      (b) => b.name.toLowerCase() === q || (b.aliases || []).includes(q)
    );
    if (exact.length === 1) {
      return { bankCode: exact[0].code, bankName: exact[0].name };
    }

    const partial = CANONICAL_NIGERIAN_BANKS.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        (b.aliases || []).some((a) => a.includes(q))
    );
    if (partial.length === 1) {
      return { bankCode: partial[0].code, bankName: partial[0].name };
    }
    if (partial.length > 1) {
      throw new CngnBridgeError(
        400,
        'AMBIGUOUS_BANK_NAME',
        `Bank name "${cleanName}" matches multiple banks. Specify bankCode or an exact bankName.`,
        { matches: partial.map((b) => ({ bankCode: b.code, bankName: b.name })) }
      );
    }

    throw new CngnBridgeError(
      400,
      'UNKNOWN_BANK_NAME',
      `Could not match bankName "${cleanName}". Provide a valid Nigerian bankCode.`
    );
  }

  public async upsertPartnerProfile(profile: Omit<CngnPartnerKycProfile, 'updatedAt'>): Promise<CngnPartnerKycProfile> {
    await this.ensureSchema();
    const normalized: CngnPartnerKycProfile = {
      ...profile,
      approvedWallets: (profile.approvedWallets || []).map((w) => w.trim().toLowerCase()).filter(Boolean),
      updatedAt: new Date().toISOString(),
    };
    const pool = this.getPool();
    if (!pool) {
      this.memoryPartners.set(normalized.partnerKeyId, normalized);
      return normalized;
    }

    await pool.query(
      `INSERT INTO cngn_partner_kyc_profiles (
         partner_key_id, developer_name, project_name, kyc_tier,
         self_nullifier_hash, hosted_kyc_ref_id, approved_wallets,
         daily_cap_ngn, partner_status, use_case_summary, approval_message, approved_by, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
       ON CONFLICT (partner_key_id) DO UPDATE SET
         developer_name = EXCLUDED.developer_name,
         project_name = EXCLUDED.project_name,
         kyc_tier = EXCLUDED.kyc_tier,
         self_nullifier_hash = EXCLUDED.self_nullifier_hash,
         hosted_kyc_ref_id = EXCLUDED.hosted_kyc_ref_id,
         approved_wallets = EXCLUDED.approved_wallets,
         daily_cap_ngn = EXCLUDED.daily_cap_ngn,
         partner_status = EXCLUDED.partner_status,
         use_case_summary = EXCLUDED.use_case_summary,
         approval_message = EXCLUDED.approval_message,
         approved_by = EXCLUDED.approved_by,
         updated_at = NOW()`,
      [
        normalized.partnerKeyId,
        normalized.developerName,
        normalized.projectName,
        normalized.kycTier,
        normalized.selfNullifierHash || null,
        normalized.hostedKycRefId || null,
        normalized.approvedWallets,
        normalized.dailyCapNgn,
        normalized.partnerStatus,
        normalized.useCaseSummary || null,
        normalized.approvalMessage || null,
        normalized.approvedBy || null,
      ]
    );
    return normalized;
  }

  public async getPartnerProfile(partnerKeyId: string): Promise<CngnPartnerKycProfile | null> {
    await this.ensureSchema();
    const pool = this.getPool();
    if (!pool) return this.memoryPartners.get(partnerKeyId) || null;
    const res = await pool.query('SELECT * FROM cngn_partner_kyc_profiles WHERE partner_key_id = $1', [partnerKeyId]);
    const r = res.rows[0];
    if (!r) return null;
    return {
      partnerKeyId: r.partner_key_id,
      developerName: r.developer_name,
      projectName: r.project_name,
      kycTier: Number(r.kyc_tier) as 0 | 1 | 2,
      selfNullifierHash: r.self_nullifier_hash,
      hostedKycRefId: r.hosted_kyc_ref_id,
      approvedWallets: Array.isArray(r.approved_wallets) ? r.approved_wallets : [],
      dailyCapNgn: Number(r.daily_cap_ngn),
      partnerStatus: r.partner_status,
      useCaseSummary: r.use_case_summary,
      approvalMessage: r.approval_message || null,
      approvedBy: r.approved_by,
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  public async listPartnerProfiles(): Promise<CngnPartnerKycProfile[]> {
    await this.ensureSchema();
    const pool = this.getPool();
    if (!pool) return Array.from(this.memoryPartners.values());
    const res = await pool.query('SELECT * FROM cngn_partner_kyc_profiles ORDER BY updated_at DESC');
    return res.rows.map((r) => ({
      partnerKeyId: r.partner_key_id,
      developerName: r.developer_name,
      projectName: r.project_name,
      kycTier: Number(r.kyc_tier) as 0 | 1 | 2,
      selfNullifierHash: r.self_nullifier_hash,
      hostedKycRefId: r.hosted_kyc_ref_id,
      approvedWallets: Array.isArray(r.approved_wallets) ? r.approved_wallets : [],
      dailyCapNgn: Number(r.daily_cap_ngn),
      partnerStatus: r.partner_status,
      useCaseSummary: r.use_case_summary,
      approvalMessage: r.approval_message || null,
      approvedBy: r.approved_by,
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }

  private getTreasuryWalletAddress(envMode: 'sandbox' | 'live'): string {
    const addr = (process.env.CELO_CNGN_TREASURY_ADDRESS || process.env.SIVAN_CELO_AGENT_ADDRESS || '').trim();
    if (!addr || !/^0x[0-9a-fA-F]{40}$/.test(addr)) {
      if (envMode === 'sandbox') {
        throw new CngnBridgeError(503, 'TREASURY_NOT_CONFIGURED', 'CELO_CNGN_TREASURY_ADDRESS is not configured.');
      }
      throw new CngnBridgeError(503, 'TREASURY_NOT_CONFIGURED', 'CELO_CNGN_TREASURY_ADDRESS is not configured for live payouts.');
    }
    return addr;
  }

  private async getVelocityStats(partnerKeyId: string | undefined, accountNumber: string, maxPerTxNgn: number) {
    const pool = this.getPool();
    const nearCapFloor = maxPerTxNgn * 0.85;
    const now = Date.now();
    const oneHourAgo = new Date(now - 3600_000).toISOString();
    const oneDayAgo = new Date(now - 86400_000).toISOString();

    if (!pool) {
      const all = Array.from(this.memoryIntents.values()).filter(
        (i) => i.environment === 'live' && !['EXPIRED', 'PAYOUT_FAILED'].includes(i.status)
      );
      const dayAll = all.filter((i) => i.createdAt >= oneDayAgo);
      const globalDayVol = dayAll.reduce((s, i) => s + i.grossNgn, 0);
      const partnerDay = partnerKeyId ? dayAll.filter((i) => i.partnerKeyId === partnerKeyId) : [];
      const partner1h = partnerDay.filter((i) => i.createdAt >= oneHourAgo);
      const nubanDay = dayAll.filter((i) => i.accountNumber === accountNumber);
      const distinctSenders = new Set(nubanDay.map((i) => i.partnerKeyId || i.senderWallet || i.userId).filter(Boolean)).size;
      return {
        globalDayVol,
        partnerDayVol: partnerDay.reduce((s, i) => s + i.grossNgn, 0),
        partnerTxCount1h: partner1h.length,
        nearCapTxCount1h: partner1h.filter((i) => i.grossNgn >= nearCapFloor).length,
        recipientNubanVol24h: nubanDay.reduce((s, i) => s + i.grossNgn, 0),
        recipientNubanCount24h: nubanDay.length,
        distinctSendersToNuban24h: distinctSenders,
      };
    }

    const activeFilter = `environment = 'live' AND status NOT IN ('EXPIRED', 'PAYOUT_FAILED') AND created_at >= NOW() - INTERVAL '24 hours'`;
    const [globalRes, partnerRes, nubanRes] = await Promise.all([
      pool.query(`SELECT COALESCE(SUM(gross_ngn), 0) AS vol FROM cngn_treasury_payout_intents WHERE ${activeFilter}`),
      partnerKeyId
        ? pool.query(
            `SELECT
               COALESCE(SUM(gross_ngn), 0) AS vol_24h,
               COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '1 hour') AS cnt_1h,
               COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '1 hour' AND gross_ngn >= $2) AS near_cap_1h
             FROM cngn_treasury_payout_intents
             WHERE ${activeFilter} AND partner_key_id = $1`,
            [partnerKeyId, nearCapFloor]
          )
        : Promise.resolve({ rows: [{ vol_24h: 0, cnt_1h: 0, near_cap_1h: 0 }] }),
      pool.query(
        `SELECT
           COALESCE(SUM(gross_ngn), 0) AS vol_24h,
           COUNT(*) AS cnt_24h,
           COUNT(DISTINCT COALESCE(partner_key_id, sender_wallet, user_id)) AS distinct_senders
         FROM cngn_treasury_payout_intents
         WHERE ${activeFilter} AND account_number = $1`,
        [accountNumber]
      ),
    ]);

    return {
      globalDayVol: Number(globalRes.rows[0]?.vol || 0),
      partnerDayVol: Number(partnerRes.rows[0]?.vol_24h || 0),
      partnerTxCount1h: Number(partnerRes.rows[0]?.cnt_1h || 0),
      nearCapTxCount1h: Number(partnerRes.rows[0]?.near_cap_1h || 0),
      recipientNubanVol24h: Number(nubanRes.rows[0]?.vol_24h || 0),
      recipientNubanCount24h: Number(nubanRes.rows[0]?.cnt_24h || 0),
      distinctSendersToNuban24h: Number(nubanRes.rows[0]?.distinct_senders || 0),
    };
  }

  public async createPayoutIntent(input: CreateCngnIntentInput): Promise<CngnPayoutIntentRecord> {
    await this.ensureSchema();
    const settings = await this.getSettings();

    if (input.environment === 'live' && !settings.bridgeEnabled) {
      throw new CngnBridgeError(503, 'BRIDGE_PAUSED', 'The cNGN payout bridge is currently paused by Admin.');
    }

    const grossNgn = Number(input.cngnAmount);
    if (!Number.isFinite(grossNgn) || grossNgn < settings.minPerTxNgn || grossNgn > settings.maxPerTxNgn) {
      throw new CngnBridgeError(
        400,
        'AMOUNT_OUT_OF_RANGE',
        `Payout amount must be between ${settings.minPerTxNgn} and ${settings.maxPerTxNgn} NGN.`
      );
    }

    const cleanAccount = String(input.accountNumber || '').trim();
    if (!/^\d{10}$/.test(cleanAccount)) {
      throw new CngnBridgeError(400, 'INVALID_NUBAN', 'accountNumber must be a valid 10-digit Nigerian NUBAN.');
    }

    const resolvedBank = this.resolveBankIdentifier(input.bankCode, input.bankName);

    // Check Partner KYC profile if live
    let partnerProfile: CngnPartnerKycProfile | null = null;
    if (input.partnerKeyId) {
      partnerProfile = await this.getPartnerProfile(input.partnerKeyId);
      if (partnerProfile?.partnerStatus === 'suspended') {
        throw new CngnBridgeError(403, 'PARTNER_SUSPENDED', 'Partner API key is suspended.');
      }
      if (input.environment === 'live' && (!partnerProfile || partnerProfile.kycTier < 1 || partnerProfile.partnerStatus !== 'active')) {
        throw new CngnBridgeError(
          403,
          'PARTNER_KYC_REQUIRED',
          'Tier 1 partner KYC and Founder approval are required before creating live cNGN payouts.'
        );
      }
    }

    const unifiedFeeNgn = this.calculateUnifiedFee(grossNgn, settings);
    const netPayoutNgn = Math.round((grossNgn - unifiedFeeNgn) * 100) / 100;
    if (netPayoutNgn <= 0) {
      throw new CngnBridgeError(400, 'AMOUNT_BELOW_FEE', 'Payout amount must exceed the settlement fee.');
    }

    const treasuryWallet = this.getTreasuryWalletAddress(input.environment);

    // Velocity, Cap, and Float checks (live mode)
    const stats = await this.getVelocityStats(input.partnerKeyId, cleanAccount, settings.maxPerTxNgn);
    if (input.environment === 'live') {
      if (stats.globalDayVol + grossNgn > settings.dailyGlobalCapNgn) {
        throw new CngnBridgeError(429, 'DAILY_GLOBAL_CAP_EXCEEDED', 'Daily global cNGN bridge cap reached.');
      }
      const partnerCap = partnerProfile?.dailyCapNgn || settings.defaultPartnerDailyCapNgn;
      if (input.partnerKeyId && stats.partnerDayVol + grossNgn > partnerCap) {
        throw new CngnBridgeError(429, 'PARTNER_DAILY_CAP_EXCEEDED', 'Partner daily payout cap reached.');
      }
      if (stats.recipientNubanVol24h + grossNgn > settings.perRecipient24hCapNgn || stats.recipientNubanCount24h >= 3) {
        throw new CngnBridgeError(429, 'RECIPIENT_24H_CAP_EXCEEDED', 'Recipient NUBAN 24-hour payout limit reached.');
      }
      if (this.deps.getAvailableFloatNgn) {
        await this.selectPayoutProvider(settings, netPayoutNgn);
      }
    }

    // Live NIBSS Name Enquiry (or sandbox mock for non-live test NUBAN)
    let accountName = 'SANDBOX TEST RECIPIENT';
    if (input.environment === 'live' || this.deps.resolveAccount) {
      const resolver = this.deps.resolveAccount || resolvePaystackBankAccount;
      try {
        const acct = await resolver(resolvedBank.bankCode, cleanAccount);
        if (!acct?.accountName) {
          throw new CngnBridgeError(
            400,
            'ACCOUNT_NOT_FOUND',
            'Could not verify bank account number with the selected bank.'
          );
        }
        accountName = acct.accountName;
      } catch (err: any) {
        if (err instanceof CngnBridgeError) throw err;
        throw new CngnBridgeError(
          400,
          'ACCOUNT_NOT_FOUND',
          err?.message || 'Could not verify bank account number with the selected bank.'
        );
      }
    }

    // Real-time Fraud_engine gate BEFORE creating intent
    const evalFn = this.deps.evaluateFraud || ((req) => fraudClient.evaluate(req));
    const fraudRes = await evalFn({
      requestId: input.requestId,
      userId: input.partnerKeyId || input.userId || 'agent_caller',
      operationType: 'bank_cashout',
      amount: grossNgn,
      currency: 'NGN',
      failClosed: input.environment === 'live' && grossNgn >= settings.fraudFailClosedThresholdNgn,
      destination: {
        senderAddress: input.senderWallet,
        accountNumber: cleanAccount,
        bankCode: resolvedBank.bankCode,
        chain: 'celo',
        distinctSendersToNuban24h: stats.distinctSendersToNuban24h + 1,
      },
      clientMetadata: {
        channel: 'developer_api',
        ipAddress: input.ipAddress,
        recentTxCount1h: stats.partnerTxCount1h,
        recentVolume24h: stats.partnerDayVol,
        nearCapTxCount1h: stats.nearCapTxCount1h,
        perTxCap: settings.maxPerTxNgn,
        recipientNubanVolume24h: stats.recipientNubanVol24h,
        perRecipient24hCap: settings.perRecipient24hCapNgn,
      },
    });

    if (fraudRes.verdict === 'block') {
      throw new CngnBridgeError(403, 'FRAUD_BLOCKED', 'Payout intent blocked by risk engine.', {
        evaluationId: fraudRes.evaluationId,
        reasons: fraudRes.reasons,
      });
    }

    const id = `cngn_${crypto.randomUUID()}`;
    const merchantTxRef = `SIV-CNGN-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const expectedCngnRaw = (BigInt(Math.round(grossNgn * 100)) * BigInt(10 ** (CELO_CNGN_DECIMALS - 2))).toString();
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + 15 * 60_000).toISOString();

    const record: CngnPayoutIntentRecord = {
      id,
      environment: input.environment,
      userId: input.userId || null,
      partnerKeyId: input.partnerKeyId || null,
      agentId: input.agentId || null,
      serviceAgreementId: input.serviceAgreementId || null,
      merchantTxRef,
      celoTxHash: null,
      celoLogIndex: null,
      senderWallet: input.senderWallet ? input.senderWallet.trim().toLowerCase() : null,
      treasuryWallet,
      expectedCngnRaw,
      receivedCngnRaw: null,
      grossNgn,
      unifiedFeeNgn,
      netPayoutNgn,
      bankCode: resolvedBank.bankCode,
      bankName: resolvedBank.bankName,
      accountNumber: cleanAccount,
      accountName,
      status: 'AWAITING_CNGN',
      dispatchedProvider: null,
      providerReference: null,
      fraudEvaluationId: fraudRes.evaluationId,
      fraudVerdict: fraudRes.verdict,
      createdAt: nowIso,
      expiresAt: expiresIso,
      verifiedAt: null,
      completedAt: null,
    };

    const pool = this.getPool();
    if (!pool) {
      this.memoryIntents.set(record.id, record);
      return record;
    }

    await pool.query(
      `INSERT INTO cngn_treasury_payout_intents (
         id, environment, user_id, partner_key_id, agent_id, service_agreement_id,
         merchant_tx_ref, sender_wallet, treasury_wallet, expected_cngn_raw,
         gross_ngn, unified_fee_ngn, net_payout_ngn,
         bank_code, bank_name, account_number, account_name,
         status, fraud_evaluation_id, fraud_verdict, created_at, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
      [
        record.id,
        record.environment,
        record.userId,
        record.partnerKeyId,
        record.agentId,
        record.serviceAgreementId,
        record.merchantTxRef,
        record.senderWallet,
        record.treasuryWallet,
        record.expectedCngnRaw,
        record.grossNgn,
        record.unifiedFeeNgn,
        record.netPayoutNgn,
        record.bankCode,
        record.bankName,
        record.accountNumber,
        record.accountName,
        record.status,
        record.fraudEvaluationId,
        record.fraudVerdict,
        record.createdAt,
        record.expiresAt,
      ]
    );

    return record;
  }

  public async getIntent(intentId: string): Promise<CngnPayoutIntentRecord | null> {
    await this.ensureSchema();
    const pool = this.getPool();
    if (!pool) return this.memoryIntents.get(intentId) || null;
    const res = await pool.query('SELECT * FROM cngn_treasury_payout_intents WHERE id = $1', [intentId]);
    return res.rows[0] ? this.mapRow(res.rows[0]) : null;
  }

  public async listIntents(limit = 50): Promise<CngnPayoutIntentRecord[]> {
    await this.ensureSchema();
    const nowMs = Date.now();
    const pool = this.getPool();
    if (!pool) {
      for (const r of this.memoryIntents.values()) {
        if (r.status === 'AWAITING_CNGN' && Date.parse(r.expiresAt) < nowMs) {
          r.status = 'EXPIRED';
        }
      }
      return Array.from(this.memoryIntents.values())
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit);
    }
    await pool
      .query(
        `UPDATE cngn_treasury_payout_intents
         SET status = 'EXPIRED'
         WHERE status = 'AWAITING_CNGN' AND expires_at < NOW()`
      )
      .catch(() => undefined);
    const res = await pool.query(
      'SELECT * FROM cngn_treasury_payout_intents ORDER BY created_at DESC LIMIT $1',
      [Math.min(Math.max(1, limit), 200)]
    );
    return res.rows.map((r) => this.mapRow(r));
  }

  /**
   * Confirms an intent with a Celo cNGN txHash.
   * Enforces all 8 anti-fraud checks before dispatching idempotent payout via banking-rail-registry.ts.
   */
  public async confirmIntentWithTxHash(intentId: string, celoTxHash: string): Promise<CngnPayoutIntentRecord> {
    await this.ensureSchema();
    const cleanHash = String(celoTxHash || '').trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(cleanHash)) {
      throw new CngnBridgeError(400, 'INVALID_TX_HASH', 'Valid 66-character hex celoTxHash is required.');
    }

    const intent = await this.getIntent(intentId);
    if (!intent) {
      throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'Payout intent not found.');
    }
    if (intent.status !== 'AWAITING_CNGN') {
      throw new CngnBridgeError(409, 'INTENT_NOT_AWAITING_CNGN', `Intent is already in status ${intent.status}.`);
    }
    if (Date.now() > new Date(intent.expiresAt).getTime()) {
      await this.setIntentStatus(intent.id, 'EXPIRED');
      throw new CngnBridgeError(410, 'INTENT_EXPIRED', 'Payout intent has expired.');
    }

    // Sandbox mode: simulate cleanly with zero live NGN or provider calls
    if (intent.environment === 'sandbox') {
      const updated: CngnPayoutIntentRecord = {
        ...intent,
        celoTxHash: cleanHash.toLowerCase(),
        celoLogIndex: 0,
        receivedCngnRaw: intent.expectedCngnRaw,
        status: 'SANDBOX_SIMULATED',
        dispatchedProvider: 'sandbox',
        providerReference: `SBX-${intent.merchantTxRef}`,
        verifiedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      };
      await this.saveSimulatedIntent(updated);
      return updated;
    }

    // LIVE MODE: 5-point + timestamp + BigInt + allowlist on-chain Celo RPC verification
    const rpc = this.deps.rpcCall || ((m, p) => celoRpc(m, p, { production: true }));
    const receipt = await rpc<any>('eth_getTransactionReceipt', [cleanHash]);
    if (!receipt) {
      throw new CngnBridgeError(409, 'TX_NOT_CONFIRMED', 'Celo transaction receipt not found on-chain yet.');
    }
    if (receipt.status !== '0x1') {
      throw new CngnBridgeError(400, 'TX_REVERTED', 'Celo transaction reverted on-chain (status != 0x1).');
    }

    // Anti-old-tx check: blockTimestamp MUST be >= intent.createdAt (minus 30s clock skew buffer)
    const block = await rpc<any>('eth_getBlockByNumber', [receipt.blockNumber, false]);
    if (!block?.timestamp) {
      throw new CngnBridgeError(502, 'BLOCK_LOOKUP_FAILED', 'Unable to verify Celo block timestamp.');
    }
    const blockTsMs = Number(BigInt(block.timestamp)) * 1000;
    const intentCreatedMs = new Date(intent.createdAt).getTime();
    if (blockTsMs < intentCreatedMs - 30_000) {
      throw new CngnBridgeError(400, 'HISTORICAL_TX_REJECTED', 'Transaction was mined before this payout intent was created.');
    }

    // Decode canonical Celo cNGN Transfer log
    const expectedTreasury = intent.treasuryWallet.toLowerCase();
    const expectedRaw = BigInt(intent.expectedCngnRaw);
    const logs: any[] = Array.isArray(receipt.logs) ? receipt.logs : [];

    let matchedLog: { logIndex: number; from: string; value: bigint } | null = null;
    for (const log of logs) {
      if (String(log.address || '').toLowerCase() !== CELO_CNGN_MAINNET.toLowerCase()) continue;
      const topics: string[] = Array.isArray(log.topics) ? log.topics : [];
      if (topics.length < 3 || String(topics[0]).toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;
      const fromAddr = `0x${String(topics[1]).slice(-40)}`.toLowerCase();
      const toAddr = `0x${String(topics[2]).slice(-40)}`.toLowerCase();
      if (toAddr !== expectedTreasury) continue;
      const value = BigInt(log.data || '0x0');
      const logIndex = typeof log.logIndex === 'string' ? Number(BigInt(log.logIndex)) : Number(log.logIndex || 0);
      matchedLog = { logIndex, from: fromAddr, value };
      break;
    }

    if (!matchedLog) {
      throw new CngnBridgeError(
        400,
        'NO_CANONICAL_CNGN_TRANSFER',
        'Transaction does not contain a canonical Celo cNGN Transfer event to Sivan treasury.'
      );
    }

    if (matchedLog.value < expectedRaw) {
      throw new CngnBridgeError(
        400,
        'UNDERPAYMENT_REJECTED',
        `Received cNGN (${matchedLog.value.toString()}) is less than expected (${expectedRaw.toString()}).`
      );
    }

    // Check partner declared wallet allowlist if configured
    if (intent.partnerKeyId) {
      const partner = await this.getPartnerProfile(intent.partnerKeyId);
      if (partner && partner.approvedWallets.length > 0 && !partner.approvedWallets.includes(matchedLog.from)) {
        throw new CngnBridgeError(
          403,
          'SENDER_WALLET_NOT_ALLOWLISTED',
          `Sender wallet ${matchedLog.from} is not in partner's approved Celo wallets.`
        );
      }
    }

    // Atomic anti-double-spend lock BEFORE calling banking-rail-registry.ts
    const settings = await this.getSettings();
    const providerName = await this.selectPayoutProvider(settings, intent.netPayoutNgn);
    await this.acquireDispatchLock(
      intent.id,
      cleanHash.toLowerCase(),
      matchedLog.logIndex,
      matchedLog.from,
      matchedLog.value.toString(),
      providerName
    );

    // Dispatch idempotent NGN transfer through banking-rail-registry.ts (NEVER hardcoded provider)
    const adapter = (this.deps.getAdapter || getBankingRailAdapter)(providerName);
    const amountKobo = Math.round(intent.netPayoutNgn * 100);
    try {
      const transfer = await adapter.createTransfer({
        providerRef: intent.merchantTxRef,
        accountNumber: intent.accountNumber,
        bankCode: intent.bankCode,
        amountKobo,
        userId: intent.partnerKeyId || intent.userId || 'agent_payout',
        accountName: intent.accountName,
        narration: `Sivan Service Agreement Payout ${intent.merchantTxRef.slice(-8)}`,
      });

      const nextStatus: CngnIntentStatus =
        transfer.status === 'success'
          ? 'COMPLETED'
          : transfer.status === 'failed'
            ? 'PAYOUT_FAILED'
            : transfer.status === 'reversed'
              ? 'PAYOUT_REVERSED'
              : 'PAYOUT_PENDING_CONFIRMATION';

      return await this.updateAfterDispatch(intent.id, nextStatus, transfer.providerTransferId || transfer.providerRef);
    } catch {
      // Timeout or unknown provider outcome: stay PAYOUT_UNKNOWN — NEVER blindly retry on another provider
      return await this.updateAfterDispatch(intent.id, 'PAYOUT_UNKNOWN', null);
    }
  }

  /**
   * Authoritative reconciliation against the exact dispatched_provider.
   */
  public async reconcileIntentStatus(intentId: string): Promise<CngnPayoutIntentRecord> {
    await this.ensureSchema();
    const intent = await this.getIntent(intentId);
    if (!intent) throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'Payout intent not found.');
    if (!intent.dispatchedProvider || intent.dispatchedProvider === 'sandbox') return intent;

    const adapter = (this.deps.getAdapter || getBankingRailAdapter)(intent.dispatchedProvider);
    const transfer = await adapter.getTransfer(intent.merchantTxRef);
    const mapped: CngnIntentStatus =
      transfer.status === 'success'
        ? 'COMPLETED'
        : transfer.status === 'failed'
          ? 'PAYOUT_FAILED'
          : transfer.status === 'reversed'
            ? 'PAYOUT_REVERSED'
            : 'PAYOUT_PENDING_CONFIRMATION';

    return await this.updateAfterDispatch(intent.id, mapped, transfer.providerTransferId || intent.providerReference || null);
  }

  /**
   * Idempotently applies a cryptographically verified outbound transfer webhook
   * (transfer.success / transfer.failed / transfer.reversed) to the matching
   * cngn_treasury_payout_intents row by merchant_tx_ref or provider_reference.
   */
  public async handleOutboundTransferWebhook(params: {
    provider: string;
    eventType: 'transfer.success' | 'transfer.failed' | 'transfer.reversed';
    providerRef: string;
  }): Promise<{ matched: boolean; intentId?: string; status?: CngnIntentStatus }> {
    const cleanRef = String(params.providerRef || '').trim();
    if (!cleanRef) return { matched: false };

    await this.ensureSchema();
    const targetStatus: CngnIntentStatus =
      params.eventType === 'transfer.success'
        ? 'COMPLETED'
        : params.eventType === 'transfer.reversed'
          ? 'PAYOUT_REVERSED'
          : 'PAYOUT_FAILED';

    const pool = this.getPool();
    if (!pool) {
      for (const rec of this.memoryIntents.values()) {
        if (rec.merchantTxRef === cleanRef || rec.providerReference === cleanRef) {
          if (rec.status === 'COMPLETED' && targetStatus !== 'PAYOUT_REVERSED') {
            return { matched: true, intentId: rec.id, status: rec.status };
          }
          rec.status = targetStatus;
          if (targetStatus === 'COMPLETED') rec.completedAt = new Date().toISOString();
          if (rec.environment === 'live' && (targetStatus === 'PAYOUT_FAILED' || targetStatus === 'PAYOUT_REVERSED')) {
            return { matched: true, intentId: rec.id, status: (await this.refundFailedPayoutOnChain(rec.id)).status };
          }
          return { matched: true, intentId: rec.id, status: rec.status };
        }
      }
      return { matched: false };
    }

    const found = await pool.query(
      `SELECT id, status FROM cngn_treasury_payout_intents
       WHERE merchant_tx_ref = $1 OR provider_reference = $1
       LIMIT 1`,
      [cleanRef]
    );
    const row = found.rows[0];
    if (!row) return { matched: false };

    // Never downgrade COMPLETED unless an authoritative reversal arrives
    if (row.status === 'COMPLETED' && targetStatus !== 'PAYOUT_REVERSED') {
      return { matched: true, intentId: String(row.id), status: 'COMPLETED' };
    }

    const updated = await this.updateAfterDispatch(String(row.id), targetStatus, cleanRef);
    return { matched: true, intentId: updated.id, status: updated.status };
  }

  /**
   * Shared cross-endpoint replay lock (bank payouts + agentic utilities).
   * Guarantees a single Celo cNGN (txHash, logIndex) can NEVER be redeemed twice
   * across /api/v1/cngn/payout-intents and /api/v1/cngn/utility-intents.
   */
  public async acquireCrossEndpointTxLock(
    txHashLower: string,
    logIndex: number,
    intentType: 'payout' | 'utility',
    intentId: string
  ): Promise<void> {
    await this.ensureSchema();
    const lockKey = `${txHashLower}:${logIndex}`;
    const pool = this.getPool();
    if (!pool) {
      if (this.memoryTxLocks.has(lockKey)) {
        throw new CngnBridgeError(409, 'TX_ALREADY_REDEEMED', 'This Celo cNGN transaction has already been redeemed.');
      }
      this.memoryTxLocks.add(lockKey);
      return;
    }

    const res = await pool.query(
      `INSERT INTO cngn_redeemed_tx_locks (tx_hash_lower, log_index, intent_type, intent_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tx_hash_lower, log_index) DO NOTHING
       RETURNING intent_id`,
      [txHashLower, logIndex, intentType, intentId]
    );
    if (res.rowCount !== 1) {
      throw new CngnBridgeError(409, 'TX_ALREADY_REDEEMED', 'This Celo cNGN transaction has already been redeemed.');
    }
  }

  /**
   * Reusable 8-point Celo Mainnet cNGN on-chain verifier shared by bank payouts and utilities.
   */
  public async verifyOnChainCngnTransfer(params: {
    celoTxHash: string;
    createdAt: string;
    treasuryWallet: string;
    expectedCngnRaw: string;
    partnerKeyId?: string | null;
  }): Promise<{ txHashLower: string; logIndex: number; from: string; valueRaw: string }> {
    const cleanHash = String(params.celoTxHash || '').trim();
    if (!/^0x[a-fA-F0-9]{64}$/.test(cleanHash)) {
      throw new CngnBridgeError(400, 'INVALID_TX_HASH', 'celoTxHash must be a valid 32-byte 0x transaction hash.');
    }
    const rpc = this.deps.rpcCall || ((m, p) => celoRpc(m, p, { production: true }));
    const receipt = await rpc<any>('eth_getTransactionReceipt', [cleanHash]);
    if (!receipt) {
      throw new CngnBridgeError(409, 'TX_NOT_CONFIRMED', 'Celo transaction receipt not found on-chain yet.');
    }
    if (receipt.status !== '0x1') {
      throw new CngnBridgeError(400, 'TX_REVERTED', 'Celo transaction reverted on-chain (status != 0x1).');
    }

    const block = await rpc<any>('eth_getBlockByNumber', [receipt.blockNumber, false]);
    if (!block?.timestamp) {
      throw new CngnBridgeError(502, 'BLOCK_LOOKUP_FAILED', 'Unable to verify Celo block timestamp.');
    }
    const blockTsMs = Number(BigInt(block.timestamp)) * 1000;
    const intentCreatedMs = new Date(params.createdAt).getTime();
    if (blockTsMs < intentCreatedMs - 30_000) {
      throw new CngnBridgeError(400, 'HISTORICAL_TX_REJECTED', 'Transaction was mined before this intent was created.');
    }

    const expectedTreasury = params.treasuryWallet.toLowerCase();
    const expectedRaw = BigInt(params.expectedCngnRaw);
    const logs: any[] = Array.isArray(receipt.logs) ? receipt.logs : [];

    let matchedLog: { logIndex: number; from: string; value: bigint } | null = null;
    for (const log of logs) {
      if (String(log.address || '').toLowerCase() !== CELO_CNGN_MAINNET.toLowerCase()) continue;
      const topics: string[] = Array.isArray(log.topics) ? log.topics : [];
      if (topics.length < 3 || String(topics[0]).toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;
      const fromAddr = `0x${String(topics[1]).slice(-40)}`.toLowerCase();
      const toAddr = `0x${String(topics[2]).slice(-40)}`.toLowerCase();
      if (toAddr !== expectedTreasury) continue;
      const value = BigInt(log.data || '0x0');
      const logIndex = typeof log.logIndex === 'string' ? Number(BigInt(log.logIndex)) : Number(log.logIndex || 0);
      matchedLog = { logIndex, from: fromAddr, value };
      break;
    }

    if (!matchedLog) {
      throw new CngnBridgeError(
        400,
        'NO_CANONICAL_CNGN_TRANSFER',
        'Transaction does not contain a canonical Celo cNGN Transfer event to Sivan treasury.'
      );
    }
    if (matchedLog.value < expectedRaw) {
      throw new CngnBridgeError(
        400,
        'UNDERPAYMENT_REJECTED',
        `Received cNGN (${matchedLog.value.toString()}) is less than expected (${expectedRaw.toString()}).`
      );
    }

    if (params.partnerKeyId) {
      const partner = await this.getPartnerProfile(params.partnerKeyId);
      if (partner && partner.approvedWallets.length > 0 && !partner.approvedWallets.includes(matchedLog.from)) {
        throw new CngnBridgeError(
          403,
          'SENDER_WALLET_NOT_ALLOWLISTED',
          `Sender wallet ${matchedLog.from} is not in partner's approved Celo wallets.`
        );
      }
    }

    return {
      txHashLower: cleanHash.toLowerCase(),
      logIndex: matchedLog.logIndex,
      from: matchedLog.from,
      valueRaw: matchedLog.value.toString(),
    };
  }

  private async acquireDispatchLock(
    intentId: string,
    txHashLower: string,
    logIndex: number,
    senderWallet: string,
    receivedRaw: string,
    providerName: string
  ): Promise<void> {
    await this.acquireCrossEndpointTxLock(txHashLower, logIndex, 'payout', intentId);
    const pool = this.getPool();
    if (!pool) {
      const row = this.memoryIntents.get(intentId);
      if (!row || row.status !== 'AWAITING_CNGN') {
        throw new CngnBridgeError(409, 'INTENT_ALREADY_CLAIMED', 'Payout intent was already claimed by another request.');
      }
      row.celoTxHash = txHashLower;
      row.celoLogIndex = logIndex;
      row.senderWallet = senderWallet;
      row.receivedCngnRaw = receivedRaw;
      row.dispatchedProvider = providerName;
      row.status = 'PAYOUT_DISPATCHING';
      row.verifiedAt = new Date().toISOString();
      return;
    }

    try {
      const res = await pool.query(
        `UPDATE cngn_treasury_payout_intents
         SET celo_tx_hash = $2,
             celo_log_index = $3,
             sender_wallet = $4,
             received_cngn_raw = $5,
             dispatched_provider = $6,
             status = 'PAYOUT_DISPATCHING',
             verified_at = NOW()
         WHERE id = $1 AND status = 'AWAITING_CNGN'
         RETURNING id`,
        [intentId, txHashLower, logIndex, senderWallet, receivedRaw, providerName]
      );
      if (res.rowCount === 0) {
        throw new CngnBridgeError(409, 'INTENT_ALREADY_CLAIMED', 'Payout intent was already claimed by another request.');
      }
    } catch (err: any) {
      if (err?.code === '23505') {
        throw new CngnBridgeError(409, 'TX_ALREADY_REDEEMED', 'This Celo cNGN transaction has already been redeemed.');
      }
      throw err;
    }
  }

  private async updateAfterDispatch(
    intentId: string,
    status: CngnIntentStatus,
    providerReference: string | null
  ): Promise<CngnPayoutIntentRecord> {
    const pool = this.getPool();
    const completedAt = status === 'COMPLETED' ? new Date().toISOString() : null;
    if (!pool) {
      const row = this.memoryIntents.get(intentId)!;
      row.status = status;
      if (providerReference) row.providerReference = providerReference;
      if (completedAt) row.completedAt = completedAt;
      if (row.environment === 'live' && (status === 'PAYOUT_FAILED' || status === 'PAYOUT_REVERSED')) {
        return await this.refundFailedPayoutOnChain(intentId);
      }
      return { ...row };
    }
    const res = await pool.query(
      `UPDATE cngn_treasury_payout_intents
       SET status = $2,
           provider_reference = COALESCE($3, provider_reference),
           completed_at = COALESCE($4, completed_at)
       WHERE id = $1
       RETURNING *`,
      [intentId, status, providerReference, completedAt]
    );
    const updated = this.mapRow(res.rows[0]);
    if (updated.environment === 'live' && (status === 'PAYOUT_FAILED' || status === 'PAYOUT_REVERSED')) {
      return await this.refundFailedPayoutOnChain(intentId);
    }
    return updated;
  }

  /**
   * Exact full-amount on-chain cNGN refund to the verified senderWallet.
   * Never issues partial refunds and never refunds on PAYOUT_UNKNOWN/timeout.
   */
  public async refundFailedPayoutOnChain(intentId: string): Promise<CngnPayoutIntentRecord> {
    await this.ensureSchema();
    const pool = this.getPool();
    const broadcaster = this.deps.refundBroadcaster || executeExactCngnOnChainRefund;

    if (!pool) {
      const row = this.memoryIntents.get(intentId);
      if (!row) throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'Payout intent not found.');
      if (row.environment !== 'live' || !['PAYOUT_FAILED', 'PAYOUT_REVERSED'].includes(row.status)) {
        return { ...row };
      }
      if (row.refundStatus === 'LOCKED' || row.refundStatus === 'REFUNDED') {
        return { ...row };
      }
      if (!row.senderWallet || !row.receivedCngnRaw) {
        row.refundStatus = 'FAILED';
        row.refundError = 'Missing verified senderWallet or receivedCngnRaw.';
        return { ...row };
      }
      row.refundStatus = 'LOCKED';
      const result = await broadcaster({
        intentId: row.id,
        senderWallet: row.senderWallet,
        receivedCngnRaw: row.receivedCngnRaw,
      });
      row.refundStatus = result.outcome;
      row.refundAmountRaw = result.amountRaw;
      row.refundTxHash = result.txHash || null;
      row.refundError = result.error || null;
      if (result.outcome === 'REFUNDED') {
        row.refundedAt = new Date().toISOString();
      }
      return { ...row };
    }

    const lockRes = await pool.query(
      `UPDATE cngn_treasury_payout_intents
       SET refund_status = 'LOCKED', refund_error = NULL
       WHERE id = $1
         AND environment = 'live'
         AND status IN ('PAYOUT_FAILED', 'PAYOUT_REVERSED')
         AND COALESCE(refund_status, 'NONE') IN ('NONE', 'FAILED', 'PENDING_TOPUP')
       RETURNING *`,
      [intentId]
    );
    if (lockRes.rowCount === 0) {
      const existing = await this.getIntent(intentId);
      if (!existing) throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'Payout intent not found.');
      return existing;
    }

    const locked = this.mapRow(lockRes.rows[0]);
    if (!locked.senderWallet || !locked.receivedCngnRaw) {
      const errRes = await pool.query(
        `UPDATE cngn_treasury_payout_intents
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
      `UPDATE cngn_treasury_payout_intents
       SET refund_status = $2,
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

  private async saveSimulatedIntent(record: CngnPayoutIntentRecord): Promise<void> {
    const pool = this.getPool();
    if (!pool) {
      this.memoryIntents.set(record.id, record);
      return;
    }
    await pool.query(
      `UPDATE cngn_treasury_payout_intents
       SET celo_tx_hash = $2, celo_log_index = $3, received_cngn_raw = $4,
           status = $5, dispatched_provider = $6, provider_reference = $7,
           verified_at = $8, completed_at = $9
       WHERE id = $1`,
      [
        record.id,
        record.celoTxHash,
        record.celoLogIndex,
        record.receivedCngnRaw,
        record.status,
        record.dispatchedProvider,
        record.providerReference,
        record.verifiedAt,
        record.completedAt,
      ]
    );
  }

  private async setIntentStatus(intentId: string, status: CngnIntentStatus): Promise<void> {
    const pool = this.getPool();
    if (!pool) {
      const row = this.memoryIntents.get(intentId);
      if (row) row.status = status;
      return;
    }
    await pool.query('UPDATE cngn_treasury_payout_intents SET status = $2 WHERE id = $1', [intentId, status]);
  }

  private mapRow(r: any): CngnPayoutIntentRecord {
    return {
      id: r.id,
      environment: r.environment,
      userId: r.user_id,
      partnerKeyId: r.partner_key_id,
      agentId: r.agent_id,
      serviceAgreementId: r.service_agreement_id,
      merchantTxRef: r.merchant_tx_ref,
      celoTxHash: r.celo_tx_hash,
      celoLogIndex: r.celo_log_index,
      senderWallet: r.sender_wallet,
      treasuryWallet: r.treasury_wallet,
      expectedCngnRaw: String(r.expected_cngn_raw),
      receivedCngnRaw: r.received_cngn_raw != null ? String(r.received_cngn_raw) : null,
      grossNgn: Number(r.gross_ngn),
      unifiedFeeNgn: Number(r.unified_fee_ngn),
      netPayoutNgn: Number(r.net_payout_ngn),
      bankCode: r.bank_code,
      bankName: r.bank_name,
      accountNumber: r.account_number,
      accountName: r.account_name,
      status: r.status,
      dispatchedProvider: r.dispatched_provider,
      providerReference: r.provider_reference,
      fraudEvaluationId: r.fraud_evaluation_id,
      fraudVerdict: r.fraud_verdict,
      refundStatus: (r.refund_status || 'NONE') as CngnRefundStatus,
      refundTxHash: r.refund_tx_hash || null,
      refundAmountRaw: r.refund_amount_raw != null ? String(r.refund_amount_raw) : null,
      refundError: r.refund_error || null,
      refundedAt: r.refunded_at ? new Date(r.refunded_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
      expiresAt: new Date(r.expires_at).toISOString(),
      verifiedAt: r.verified_at ? new Date(r.verified_at).toISOString() : null,
      completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
    };
  }
}

export const cngnTreasuryBridgeService = new CngnTreasuryBridgeService({
  getAvailableFloatNgn: async (providerName: string) => {
    const { getLiveFloatBalanceForRail } = await import('../../admin/admin-float-settings.service.js');
    return getLiveFloatBalanceForRail(providerName);
  },
});
