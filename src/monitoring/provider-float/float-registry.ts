import type { IProviderFloatAdapter, AdminFloatSettings } from './float-adapter.interface.js';
import { NombaFloatAdapter } from './adapters/nomba-float.adapter.js';
import { NinePsbFloatAdapter } from './adapters/ninepsb-float.adapter.js';
import { PaystackFloatAdapter } from './adapters/paystack-float.adapter.js';
import { VtuFloatAdapter } from './adapters/vtu-ng-float.adapter.js';
import { OnChainGasFloatAdapter } from './adapters/onchain-gas-float.adapter.js';
import { OfframpProvisionFloatAdapter } from './adapters/offramp-provision-float.adapter.js';

export function railNameToFloatProviderId(railName: string): string | null {
  const normalized = String(railName || '').toLowerCase().trim();
  if (normalized === 'nomba') return 'nomba_payout';
  if (normalized === '9psb' || normalized === 'ninepsb') return 'ninepsb_payout';
  if (normalized === 'paystack') return 'paystack_payout';
  return null;
}

export class ProviderFloatRegistry {
  private adapters = new Map<string, IProviderFloatAdapter>();

  constructor() {
    this.registerDefaults();
  }

  private registerDefaults(): void {
    this.register(new NombaFloatAdapter());
    this.register(new NinePsbFloatAdapter());
    this.register(new PaystackFloatAdapter());
    this.register(new VtuFloatAdapter());
    this.register(new OnChainGasFloatAdapter());
    this.register(new OfframpProvisionFloatAdapter());
  }

  register(adapter: IProviderFloatAdapter): void {
    this.adapters.set(adapter.providerId, adapter);
  }

  get(providerId: string): IProviderFloatAdapter | undefined {
    return this.adapters.get(providerId);
  }

  getAll(): IProviderFloatAdapter[] {
    return Array.from(this.adapters.values());
  }

  getEnabled(settings?: AdminFloatSettings, activePayoutFloatIds?: Set<string>): IProviderFloatAdapter[] {
    const all = this.getAll();

    return all.filter((adapter) => {
      // For NGN payout float adapters, strictly follow the active banking rail(s)
      // so retired/inactive rails (such as Paystack) never trigger false float alerts.
      if (adapter.category === 'payout' && activePayoutFloatIds && activePayoutFloatIds.size > 0) {
        if (!activePayoutFloatIds.has(adapter.providerId)) {
          return false;
        }
      }

      if (!settings || !settings.monitors) {
        return adapter.providerId !== 'sivan_offramp_pool';
      }

      const monitor = settings.monitors[adapter.providerId];
      if (monitor !== undefined) {
        // Active payout rails are monitored unless explicitly disabled for that active rail
        if (adapter.category === 'payout' && activePayoutFloatIds?.has(adapter.providerId)) {
          return monitor.enabled !== false;
        }
        return monitor.enabled;
      }
      return adapter.providerId !== 'sivan_offramp_pool';
    });
  }
}

export const providerFloatRegistry = new ProviderFloatRegistry();

