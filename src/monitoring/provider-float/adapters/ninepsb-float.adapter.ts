import type { IProviderFloatAdapter, FloatBalanceResult } from '../float-adapter.interface.js';

/**
 * 9PSB NGN Payout Pool float adapter.
 * Ready to activate once 9PSB credentials and settlement wallet number are provisioned.
 */
export class NinePsbFloatAdapter implements IProviderFloatAdapter {
  readonly providerId = 'ninepsb_payout';
  readonly providerName = '9PSB NGN Payout Pool';
  readonly category = 'payout' as const;
  readonly defaultCurrency = 'NGN' as const;

  private baseUrl(): string {
    return (process.env.NINEPSB_BASE_URL || '').trim().replace(/\/+$/, '');
  }

  private username(): string {
    return (process.env.NINEPSB_USERNAME || '').trim();
  }

  private password(): string {
    return (process.env.NINEPSB_PASSWORD || '').trim();
  }

  private settlementAccount(): string {
    return (process.env.NINEPSB_SETTLEMENT_ACCOUNT || '').trim();
  }

  isConfigured(): boolean {
    return Boolean(this.baseUrl() && this.username() && this.password() && this.settlementAccount());
  }

  async fetchFloatBalance(): Promise<FloatBalanceResult> {
    const nowIso = new Date().toISOString();

    if (!this.isConfigured()) {
      return {
        providerId: this.providerId,
        providerName: this.providerName,
        category: this.category,
        currency: this.defaultCurrency,
        availableBalance: 0,
        lastCheckedAt: nowIso,
        status: 'unreachable',
        error: '9PSB settlement credentials are not configured yet',
      };
    }

    try {
      const authRes = await fetch(`${this.baseUrl()}/api/v1/authenticate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: this.username(),
          password: this.password(),
        }),
        signal: AbortSignal.timeout(8000),
      });
      const authJson = (await authRes.json()) as { access_token?: string; message?: string };
      if (!authRes.ok || !authJson?.access_token) {
        return {
          providerId: this.providerId,
          providerName: this.providerName,
          category: this.category,
          currency: this.defaultCurrency,
          availableBalance: 0,
          lastCheckedAt: nowIso,
          status: 'unreachable',
          error: `9PSB auth failed (${authRes.status}): ${authJson?.message || 'no token'}`,
        };
      }

      const balRes = await fetch(`${this.baseUrl()}/api/v1/wallet_enquiry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authJson.access_token}`,
        },
        body: JSON.stringify({ accountNo: this.settlementAccount() }),
        signal: AbortSignal.timeout(8000),
      });
      const balJson = (await balRes.json()) as {
        status?: string;
        message?: string;
        data?: { availableBalance?: string | number; balance?: string | number };
      };

      const raw = balJson?.data?.availableBalance ?? balJson?.data?.balance;
      const parsed = Number(raw);
      if (!balRes.ok || !Number.isFinite(parsed)) {
        return {
          providerId: this.providerId,
          providerName: this.providerName,
          category: this.category,
          currency: this.defaultCurrency,
          availableBalance: 0,
          lastCheckedAt: nowIso,
          status: 'unreachable',
          error: balJson?.message || `9PSB wallet_enquiry failed (${balRes.status})`,
        };
      }

      return {
        providerId: this.providerId,
        providerName: this.providerName,
        category: this.category,
        currency: this.defaultCurrency,
        availableBalance: Math.round(parsed * 100) / 100,
        lastCheckedAt: nowIso,
        status: 'healthy',
      };
    } catch (error: any) {
      return {
        providerId: this.providerId,
        providerName: this.providerName,
        category: this.category,
        currency: this.defaultCurrency,
        availableBalance: 0,
        lastCheckedAt: nowIso,
        status: 'unreachable',
        error: error?.message || 'Network failure connecting to 9PSB wallet_enquiry',
      };
    }
  }
}
