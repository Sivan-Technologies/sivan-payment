import { db } from '../database/json-database.js';

export type McpChainId = 'celo' | 'stellar' | 'base' | 'solana' | 'bsc';

export interface McpChainConfig {
  chain: McpChainId;
  label: string;
  chainId: string | number;
  enabled: boolean;
  assets: string[];
  rails: string[];
}

export interface McpControlsState {
  defaultNetwork: McpChainId;
  chains: McpChainConfig[];
  disabledTools: string[];
  showNgnInBalance: boolean;
  showCngnInBalance: boolean;
  updatedBy: string;
  updatedAt: string;
}

const DEFAULT_CHAINS: McpChainConfig[] = [
  {
    chain: 'celo',
    label: 'Celo Mainnet',
    chainId: 42220,
    enabled: true,
    assets: ['USDC', 'USDT', 'CELO', 'cNGN'],
    rails: ['Payment Links', 'Service Agreements', 'Textile USDT/USDC -> cNGN', 'cNGN Bank Payouts & Utilities'],
  },
  {
    chain: 'stellar',
    label: 'Stellar',
    chainId: 'pubnet',
    enabled: true,
    assets: ['USDC'],
    rails: ['Payment Links', 'Service Agreements'],
  },
  {
    chain: 'base',
    label: 'Base',
    chainId: 8453,
    enabled: true,
    assets: ['USDC'],
    rails: ['Payment Links', 'Service Agreements'],
  },
  {
    chain: 'solana',
    label: 'Solana',
    chainId: 'mainnet-beta',
    enabled: true,
    assets: ['USDC'],
    rails: ['Payment Links', 'Service Agreements'],
  },
  {
    chain: 'bsc',
    label: 'BNB Smart Chain (BSC)',
    chainId: 56,
    enabled: true,
    assets: ['USDC', 'USDT'],
    rails: ['Payment Links', 'Service Agreements'],
  },
];

const VALID_CHAIN_IDS = new Set<McpChainId>(['celo', 'stellar', 'base', 'solana', 'bsc']);

export class McpControlsService {
  private schemaReady = false;
  private cached: McpControlsState | null = null;
  private cachedAt = 0;

  private defaultState(): McpControlsState {
    return {
      defaultNetwork: 'celo',
      chains: DEFAULT_CHAINS.map((c) => ({ ...c, assets: [...c.assets], rails: [...c.rails] })),
      disabledTools: [],
      showNgnInBalance: true,
      showCngnInBalance: true,
      updatedBy: 'system',
      updatedAt: new Date().toISOString(),
    };
  }

  private normalize(raw: any): McpControlsState {
    const base = this.defaultState();
    if (!raw || typeof raw !== 'object') return base;

    const enabledMap = new Map<string, boolean>();
    if (Array.isArray(raw.chains)) {
      for (const item of raw.chains) {
        if (item && typeof item.chain === 'string' && typeof item.enabled === 'boolean') {
          enabledMap.set(item.chain.toLowerCase(), item.enabled);
        }
      }
    }

    const chains = base.chains.map((c) => ({
      ...c,
      enabled: enabledMap.has(c.chain) ? Boolean(enabledMap.get(c.chain)) : c.enabled,
    }));

    const rawDefault = String(raw.defaultNetwork || base.defaultNetwork).toLowerCase() as McpChainId;
    const defaultNetwork = VALID_CHAIN_IDS.has(rawDefault) ? rawDefault : base.defaultNetwork;
    const disabledTools: string[] = Array.isArray(raw.disabledTools)
      ? Array.from(new Set<string>(raw.disabledTools.map((t: unknown) => String(t).trim()).filter(Boolean)))
      : [];

    return {
      defaultNetwork,
      chains,
      disabledTools,
      showNgnInBalance: typeof raw.showNgnInBalance === 'boolean' ? raw.showNgnInBalance : true,
      showCngnInBalance: typeof raw.showCngnInBalance === 'boolean' ? raw.showCngnInBalance : true,
      updatedBy: String(raw.updatedBy || 'system'),
      updatedAt: String(raw.updatedAt || new Date().toISOString()),
    };
  }

  private async ensureSchema(): Promise<void> {
    if (this.schemaReady) return;
    const pool = (db as any).getPool?.();
    if (pool) {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS mcp_controls (
          id TEXT PRIMARY KEY,
          payload JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
    }
    this.schemaReady = true;
  }

  public async getControls(): Promise<McpControlsState> {
    if (this.cached && Date.now() - this.cachedAt < 10_000) {
      return this.cached;
    }

    await this.ensureSchema();
    const pool = (db as any).getPool?.();
    if (!pool) {
      if (!this.cached) {
        this.cached = this.defaultState();
      }
      this.cachedAt = Date.now();
      return this.cached;
    }

    const res = await pool.query(`SELECT payload FROM mcp_controls WHERE id = 'default' LIMIT 1`);
    const normalized = this.normalize(res.rows[0]?.payload);
    this.cached = normalized;
    this.cachedAt = Date.now();
    return normalized;
  }

  public async updateControls(
    patch: {
      defaultNetwork?: string;
      chains?: Array<{ chain: string; enabled: boolean }>;
      disabledTools?: string[];
      showNgnInBalance?: boolean;
      showCngnInBalance?: boolean;
    },
    updatedBy = 'superadmin'
  ): Promise<McpControlsState> {
    const current = await this.getControls();
    const next = this.normalize({
      defaultNetwork: patch.defaultNetwork ?? current.defaultNetwork,
      chains: patch.chains ?? current.chains,
      disabledTools: patch.disabledTools ?? current.disabledTools,
      showNgnInBalance: typeof patch.showNgnInBalance === 'boolean' ? patch.showNgnInBalance : current.showNgnInBalance,
      showCngnInBalance: typeof patch.showCngnInBalance === 'boolean' ? patch.showCngnInBalance : current.showCngnInBalance,
      updatedBy,
      updatedAt: new Date().toISOString(),
    });

    await this.ensureSchema();
    const pool = (db as any).getPool?.();
    if (pool) {
      await pool.query(
        `INSERT INTO mcp_controls (id, payload, updated_at)
         VALUES ('default', $1::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        [JSON.stringify(next)]
      );
    }

    this.cached = next;
    this.cachedAt = Date.now();
    return next;
  }

  public isChainEnabled(controls: McpControlsState, chain: string): boolean {
    const target = chain.toLowerCase();
    const entry = controls.chains.find((c) => c.chain === target);
    return entry ? entry.enabled : false;
  }

  public isToolEnabled(controls: McpControlsState, toolName: string): boolean {
    return !controls.disabledTools.includes(toolName);
  }
}

export const mcpControlsService = new McpControlsService();
