import dns from 'node:dns';
import net from 'node:net';
import type { IProviderFloatAdapter, FloatBalanceResult } from '../float-adapter.interface.js';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // ignore
}
try {
  if (typeof (net as any).setDefaultAutoSelectFamily === 'function') {
    (net as any).setDefaultAutoSelectFamily(false);
  }
} catch {
  // ignore
}

interface NombaTokenCache {
  accessToken: string;
  expiresAt: number;
}

export class NombaFloatAdapter implements IProviderFloatAdapter {
  readonly providerId = 'nomba_payout';
  readonly providerName = 'Nomba NGN Payout Pool';
  readonly category = 'payout' as const;
  readonly defaultCurrency = 'NGN' as const;

  private tokenCache?: NombaTokenCache;

  private accountId(): string {
    return (
      process.env.NOMBA_ACCOUNT_ID ||
      process.env.NOMBA_LIVE_ACCOUNT_ID ||
      process.env.NOMBA_TEST_ACCOUNT_ID ||
      ''
    ).trim();
  }

  private clientId(): string {
    return (
      process.env.NOMBA_CLIENT_ID ||
      process.env.NOMBA_LIVE_CLIENT_ID ||
      process.env.NOMBA_TEST_CLIENT_ID ||
      ''
    ).trim();
  }

  private clientSecret(): string {
    return (
      process.env.NOMBA_CLIENT_SECRET ||
      process.env.NOMBA_LIVE_CLIENT_SECRET ||
      process.env.NOMBA_TEST_CLIENT_SECRET ||
      ''
    ).trim();
  }

  private baseUrl(): string {
    return (
      process.env.NOMBA_BASE_URL ||
      process.env.NOMBA_SANDBOX_BASE_URL ||
      'https://api.nomba.com/v1'
    )
      .trim()
      .replace(/\/+$/, '');
  }

  isConfigured(): boolean {
    return Boolean(this.accountId() && this.clientId() && this.clientSecret());
  }

  private async getAccessToken(): Promise<string> {
    if (this.tokenCache && Date.now() < this.tokenCache.expiresAt) {
      return this.tokenCache.accessToken;
    }

    const res = await fetch(`${this.baseUrl()}/auth/token/issue`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        accountId: this.accountId(),
      },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: this.clientId(),
        client_secret: this.clientSecret(),
      }),
      signal: AbortSignal.timeout(8000),
    });

    const json = (await res.json()) as {
      status?: boolean;
      code?: string;
      message?: string;
      data?: { access_token?: string; expiresAt?: string };
    };

    const token = json?.data?.access_token;
    if (!res.ok || !token) {
      throw new Error(`Nomba token issue failed (${res.status}): ${json?.message || 'missing access_token'}`);
    }

    // Cache token for 45 minutes safely
    this.tokenCache = {
      accessToken: token,
      expiresAt: Date.now() + 45 * 60 * 1000,
    };
    return token;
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
        error: 'Nomba credentials are not configured in environment',
      };
    }

    try {
      const token = await this.getAccessToken();
      const response = await fetch(`${this.baseUrl()}/accounts/balance`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          accountId: this.accountId(),
        },
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        const text = await response.text();
        if (response.status === 401) {
          this.tokenCache = undefined;
        }
        return {
          providerId: this.providerId,
          providerName: this.providerName,
          category: this.category,
          currency: this.defaultCurrency,
          availableBalance: 0,
          lastCheckedAt: nowIso,
          status: 'unreachable',
          error: `Nomba balance API returned status ${response.status}: ${text.slice(0, 200)}`,
        };
      }

      // Verified live response shape:
      // {"code":"00","status":true,"data":{"amount":"964.90","currency":"NGN",...}}
      const json = (await response.json()) as {
        status?: boolean;
        code?: string;
        message?: string;
        data?: { amount?: string | number; currency?: string };
      };

      const parsedAmount = Number(json?.data?.amount);
      if (!json?.status || !Number.isFinite(parsedAmount)) {
        return {
          providerId: this.providerId,
          providerName: this.providerName,
          category: this.category,
          currency: this.defaultCurrency,
          availableBalance: 0,
          lastCheckedAt: nowIso,
          status: 'unreachable',
          error: json?.message || 'Malformed response from Nomba balance API',
        };
      }

      return {
        providerId: this.providerId,
        providerName: this.providerName,
        category: this.category,
        currency: this.defaultCurrency,
        availableBalance: Math.round(parsedAmount * 100) / 100,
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
        error: error?.message || 'Network failure connecting to Nomba balance API',
      };
    }
  }
}
