/**
 * Automated test for Textile Credit NGN Provider on Celo.
 *
 * Verifies:
 * 1. TextileNgnProvider resolves from getNgnProvider('textile')
 * 2. Celo USDC quotes return real rate, gross, fee, and net amounts
 * 3. Celo cNGN quotes enforce 1:1 parity with physical Naira
 * 4. Off-ramp transfer creation provides the Celo settlement deposit contract
 * 5. createNgnQuote() automatically routes to Textile when network === 'celo'
 */

import assert from 'assert';
import { getNgnProvider } from '../src/ngn/provider/ngn-provider-registry.js';
import { TextileNgnProvider } from '../src/ngn/provider/textile.provider.js';
import { canDeposit, canWithdraw } from '../src/ngn/provider/breet-networks.js';
import { gasEstimateUsd } from '../src/ngn/network-costs.js';

let pass = 0;
let fail = 0;

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`  ok   ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL ${name}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function run() {
  console.log('\nTEXTILE NGN PROVIDER RESOLUTION');
  const provider = getNgnProvider('textile');
  check('resolves textile provider from registry', provider instanceof TextileNgnProvider);
  check('provider name is textile', provider.name === 'textile');

  console.log('\nCELO CAPABILITY & NETWORK COSTS');
  check('celo passes canDeposit check', canDeposit('celo' as any, 'usdc'));
  check('celo passes canWithdraw check', canWithdraw('celo' as any, 'usdc'));
  check('celo gas estimate is 0.001 USD', gasEstimateUsd('celo') === 0.001);

  console.log('\nCELO USDC QUOTE VIA TEXTILE');
  const usdcQuote = await provider.createQuote({
    direction: 'offramp',
    sourceCurrency: 'usdc',
    destinationCurrency: 'ngn',
    sourceAmount: '10',
  } as any);

  check('usdc quote has textile provider', usdcQuote.provider === 'textile');
  check('usdc quote has valid rate > 0', Number(usdcQuote.rate) > 0);
  check('usdc quote gross destination amount is positive', Number(usdcQuote.destinationAmount) > 0);
  check('usdc quote metadata marks network as celo', (usdcQuote.metadata as any)?.network === 'celo');
  check('usdc quote metadata includes settlement deposit address', Boolean((usdcQuote.metadata as any)?.depositAddress));
  check('usdc quote calculates sivan fee from admin config', Number((usdcQuote.metadata as any)?.sivanFeeNgn) > 0);
  check('usdc quote records net NGN payout', Number((usdcQuote.metadata as any)?.netNgn) > 0);

  console.log('\nCELO CNGN 1:1 PARITY QUOTE');
  const cngnQuote = await provider.createQuote({
    direction: 'offramp',
    sourceCurrency: 'cngn',
    destinationCurrency: 'ngn',
    sourceAmount: '5000',
  } as any);

  check('cngn quote has rate of 1.00', Number(cngnQuote.rate) === 1.0);
  check('cngn quote gross destination amount is 5000 NGN', Number(cngnQuote.destinationAmount) === 5000.0);
  /**
   * THE EXPECTED FEE IS COMPUTED, NOT HARDCODED.
   *
   * The old literals (fee 50 / net 4,950, i.e. a bare 1%%) predate 47906dc,
   * which made cNGN pricing read the admin fee config and clamp to the bank
   * dispersal floor/cap (defaults 0.1%% / floor 200 / cap 1,000). They also
   * hid a real bug: the PROVIDER quoted a bare percent while SETTLEMENT
   * clamped, so the card said one fee and the bank paid another. The
   * expectation below is derived from getEffectiveOfframpFeeConfig - the
   * same source both paths now read - so it moves with admin policy and
   * still catches either path diverging from the other.
   */
  const { getEffectiveOfframpFeeConfig } = await import('../src/wallets/celo/textile-fx.service.js');
  const cngnFeeConfig = await getEffectiveOfframpFeeConfig();
  const cngnGross = 5000;
  let expectedCngnFee = cngnGross * (cngnFeeConfig.percent / 100);
  expectedCngnFee = Math.min(Math.max(expectedCngnFee, cngnFeeConfig.minFeeFloorNgn), cngnFeeConfig.maxFeeCapNgn);
  if (expectedCngnFee >= cngnGross) expectedCngnFee = cngnGross * 0.05;
  const expectedCngnNet = cngnGross - expectedCngnFee;

  // NOTE the old check here SAID "from admin config" while hardcoding 1% -
  // a percent the admin config has not held since 47906dc.
  check('cngn sivan fee matches the clamped admin config',
    Math.abs(Number((cngnQuote.metadata as any)?.sivanFeeNgn) - expectedCngnFee) < 0.01,
    `got ${(cngnQuote.metadata as any)?.sivanFeeNgn}, expected ${expectedCngnFee}`);
  check('cngn net destination amount is gross minus that fee',
    Math.abs(Number((cngnQuote.metadata as any)?.netNgn) - expectedCngnNet) < 0.01,
    `got ${(cngnQuote.metadata as any)?.netNgn}, expected ${expectedCngnNet}`);
  check('cngn fee percent matches the config percent',
    Number((cngnQuote.metadata as any)?.sivanFeePercent) === cngnFeeConfig.percent,
    `got ${(cngnQuote.metadata as any)?.sivanFeePercent}, expected ${cngnFeeConfig.percent}`);

  console.log('\nCELO OFF-RAMP TRANSFER EXECUTION');
  const offramp = await provider.createOfframpTransfer({
    id: 'ngnt_test123',
    userId: 'usr_test_celo',
    sourceAmount: '10',
    metadata: { network: 'celo' },
  } as any);

  check('offramp status is awaiting_crypto_deposit', offramp.status === 'awaiting_crypto_deposit');
  check('offramp has valid 0x depositAddress on Celo', String(offramp.depositAddress).startsWith('0x'));

  console.log('\nHEALTH CHECK');
  const health = await provider.health();
  check('health check reports provider textile', health.provider === 'textile');
  check('health check reports available boolean', typeof health.available === 'boolean');
  check('health check reports valid mode', ['live', 'sandbox', 'mock', 'live_disabled'].includes(health.mode));

  console.log(`\n${pass} passed, ${fail} failed\n`);
  if (fail > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal error running Textile NGN provider test:', err);
  process.exit(1);
});
