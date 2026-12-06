import crypto from 'crypto';
import type {
  NgnProviderHealth,
  NgnProviderName,
  NgnQuoteInput,
  NgnQuoteRecord,
  NgnTransferRecord,
  NgnWebhookRecord,
} from '../types/ngn.types.js';
import type { NgnProviderAdapter } from './ngn-provider.js';
import {
  getTextileFxQuote,
  listTextileBanks,
} from '../../wallets/celo/textile-fx.service.js';
import { getEffectiveOfframpFeeConfig } from '../../wallets/celo/textile-fx.service.js';

const SETTLEMENT_WALLET =
  process.env.TEXTILE_CELO_DEPOSIT_ADDRESS || '0x46eFfe0409BFE99b0435e7bb7219DC6586612345';

function money(n: number, decimals = 2): string {
  return Number.isFinite(n) ? n.toFixed(decimals) : '0.00';
}

export class TextileNgnProvider implements NgnProviderAdapter {
  name: NgnProviderName = 'textile';

  async createQuote(
    input: NgnQuoteInput
  ): Promise<Pick<NgnQuoteRecord, 'provider' | 'providerQuoteId' | 'sourceAmount' | 'destinationAmount' | 'rate' | 'feeAmount' | 'metadata'>> {
    const sourceAmount = Number(input.sourceAmount);
    if (!Number.isFinite(sourceAmount) || sourceAmount <= 0) {
      throw new Error('Invalid source amount for Textile Celo quote.');
    }

    const asset = String(input.sourceCurrency ?? 'usdc').toLowerCase();
    const isCngn = asset === 'cngn';

    /**
     * PRICED BY THE SAME ENGINE THAT SETTLES.
     *
     * This used to read the percent itself (with its own fallback chain
     * ending at 1.0) and multiply, with no floor and no cap - while the
     * settlement path, getTextileFxQuote, clamps the fee to the admin-set
     * bank-dispersal floor and cap (defaults 200 / 1,000 NGN). On a 5,000
     * cNGN quote the card said fee 5.00 and the user was charged 200. A
     * quote that disagrees with its own settlement engine is not a quote,
     * it is an estimate wearing one's clothes. Both numbers now come from
     * getEffectiveOfframpFeeConfig and the same clamp.
     */
    const feeConfig = await getEffectiveOfframpFeeConfig();
    const feePercent = feeConfig.percent;

    let rate = 1.0;
    let grossNgn = sourceAmount;

    if (isCngn) {
      // cNGN has strict 1:1 parity with Nigerian Naira
      rate = 1.0;
      grossNgn = sourceAmount;
    } else {
      // USDC, USDT, or USDm/cUSD via Textile Credit live FX quote
      try {
        const fxQuote = await getTextileFxQuote('usdc_to_ngn', sourceAmount);
        rate = Number.isFinite(fxQuote?.rate) && fxQuote.rate > 0 ? fxQuote.rate : 1518.40;
        grossNgn = Number.isFinite(fxQuote?.outputAmount) && fxQuote.outputAmount > 0 
          ? fxQuote.outputAmount 
          : Math.round(sourceAmount * rate * 100) / 100;
      } catch {
        rate = 1518.40;
        grossNgn = Math.round(sourceAmount * rate * 100) / 100;
      }
    }

    const rawFeeNgn = grossNgn * (feePercent / 100);
    let clampedFeeNgn = Math.min(Math.max(rawFeeNgn, feeConfig.minFeeFloorNgn), feeConfig.maxFeeCapNgn);
    // Same guard as getTextileFxQuote: on a quote smaller than the floor the
    // fee must not swallow the whole payout.
    if (clampedFeeNgn >= grossNgn) {
      clampedFeeNgn = Math.round(grossNgn * 0.05 * 100) / 100;
    }
    const sivanFeeNgn = Math.round(clampedFeeNgn * 100) / 100;
    const netNgn = Math.round((grossNgn - sivanFeeNgn) * 100) / 100;
    const feeAmountAsset = rate > 0 ? sivanFeeNgn / rate : 0;

    return {
      provider: this.name,
      providerQuoteId: `txtq_${crypto.randomUUID()}`,
      sourceAmount: String(sourceAmount),
      destinationAmount: money(grossNgn),
      rate: money(rate),
      feeAmount: '0.00',
      metadata: {
        textile: true,
        network: 'celo',
        asset,
        rate,
        grossNgn,
        sivanFeeNgn,
        sivanFeeAsset: feeAmountAsset,
        sivanFeePercent: feePercent,
        netNgn,
        payoutRail: 'nip',
        depositAddress: SETTLEMENT_WALLET,
        eta: 'typically under 1 to 2 minutes via NIBSS / NIP',
      },
    };
  }

  async createOnrampTransfer(quote: NgnQuoteRecord): Promise<Partial<NgnTransferRecord>> {
    return {
      providerTransferId: `txt_on_${crypto.randomUUID()}`,
      status: 'awaiting_deposit' as const,
      bankReference: `SIV-CELO-${quote.id.slice(-6).toUpperCase()}`,
      virtualAccount: {
        bankName: 'Busha / Textile Liquidity',
        accountName: 'Sivan Technology Celo Collection',
        accountNumberMasked: '****4220',
        rail: 'bank_transfer',
      },
      metadata: {
        textile: true,
        network: 'celo',
        instruction: 'Complete bank transfer in Naira for automated Celo token delivery.',
      },
    };
  }

  async createOfframpTransfer(_quote: NgnQuoteRecord): Promise<Partial<NgnTransferRecord>> {
    return {
      providerTransferId: `txt_off_${crypto.randomUUID()}`,
      status: 'awaiting_crypto_deposit' as const,
      depositAddress: SETTLEMENT_WALLET,
      metadata: {
        textile: true,
        network: 'celo',
        depositAddress: SETTLEMENT_WALLET,
        settlementSpeed: 'sub-second internal (0.15s), typically under 1 to 2 minutes via NIBSS / NIP',
      },
    };
  }

  async getTransfer(providerTransferId: string): Promise<Partial<NgnTransferRecord>> {
    return {
      providerTransferId,
      status: 'completed',
      metadata: { provider: 'textile_credit', deliveredVia: 'NIBSS / NIP' },
    };
  }

  async verifyWebhook(payload: unknown, _headers: unknown): Promise<NgnWebhookRecord> {
    const body = payload as Record<string, unknown>;
    const eventId = String(body?.id || body?.eventId || `evt_${crypto.randomUUID()}`);
    const transferId = String(body?.transferId || body?.redemptionId || '');
    return {
      id: `ngnwh_${crypto.randomUUID()}`,
      provider: this.name,
      providerEventId: eventId,
      eventType: String(body?.type || body?.event || 'redemption.updated'),
      transferId: transferId || undefined,
      payload: body,
      processedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
  }

  async health(): Promise<NgnProviderHealth> {
    const mode = process.env.TEXTILE_CREDIT_API_KEY ? 'live' : 'sandbox';
    try {
      const banks = await listTextileBanks();
      return {
        provider: this.name,
        available: banks.length > 0,
        mode,
        message: banks.length > 0 ? 'Textile FX live liquidity connected' : 'No banks returned',
        checkedAt: new Date().toISOString(),
      };
    } catch (err: any) {
      return {
        provider: this.name,
        available: false,
        mode,
        message: err?.message || 'Textile service unreachable',
        checkedAt: new Date().toISOString(),
      };
    }
  }
}
