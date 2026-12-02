import assert from 'node:assert/strict';
import {
  clearLiveAgreementFeeCache,
  quoteLiveServiceAgreementFee,
  quoteServiceAgreementFee,
} from '../src/agreements/agreement-fee-policy.js';
import { env } from '../src/config/env.js';

async function runTests() {
  const originalFetch = globalThis.fetch;
  const originalEscrowUrl = env.ESCROW_AGENT_URL;

  try {
    // 1. Live fetch uses Admin Hub 1.5% + $0 without forcing $0.50 default floor
    clearLiveAgreementFeeCache();
    (env as any).ESCROW_AGENT_URL = 'https://escrow.example.test';
    let fetchCount = 0;

    globalThis.fetch = (async (input: string | URL | Request) => {
      fetchCount += 1;
      assert.equal(String(input), 'https://escrow.example.test/api/escrows/settings/limits');
      return new Response(
        JSON.stringify({
          status: 'ok',
          usdcFeePercent: 1.5,
          usdcFeeFixed: 0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const liveQuote = await quoteLiveServiceAgreementFee(5, 'celo', 'seller');
    assert.equal(liveQuote.feeAmount, 0.075);
    assert.equal(liveQuote.sellerNetAmount, 4.925);
    assert.equal(liveQuote.buyerTotalPayable, 5);
    assert.equal(liveQuote.appliedRule, 'percent');
    assert.equal(fetchCount, 1);

    // 2. TTL cache reuses live config without a second HTTP call
    const cachedQuote = await quoteLiveServiceAgreementFee(5, 'celo', 'buyer');
    assert.equal(cachedQuote.feeAmount, 0.075);
    assert.equal(cachedQuote.buyerTotalPayable, 5.075);
    assert.equal(fetchCount, 1);

    // 3. Fallback to DEFAULT_AGREEMENT_FEE_CONFIG ($0.50 min) when endpoint fails
    clearLiveAgreementFeeCache();
    globalThis.fetch = (async () => {
      throw new Error('network down');
    }) as typeof fetch;

    const fallbackQuote = await quoteLiveServiceAgreementFee(5, 'celo', 'seller');
    const defaultQuote = quoteServiceAgreementFee(5, 'celo', 'seller');
    assert.deepEqual(fallbackQuote, defaultQuote);
    assert.equal(fallbackQuote.feeAmount, 0.5);
    assert.equal(fallbackQuote.appliedRule, 'minimum');

    console.log('✓ All agreement-fee-policy live sync tests passed');
  } finally {
    globalThis.fetch = originalFetch;
    (env as any).ESCROW_AGENT_URL = originalEscrowUrl;
    clearLiveAgreementFeeCache();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
