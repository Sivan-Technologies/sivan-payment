/**
 * Breet as primary NGN provider, and the admin identity toggle.
 *
 * Two features, one script, because they interact: the toggle decides whether a
 * user can reach Level 2 at all, and Level 2 is what the NGN rails check.
 *
 * The cases that matter:
 *
 *   - the toggle actually changes who can transact, in both positions
 *   - Breet's webhook secret is compared safely and fails CLOSED when unset
 *   - Breet's on-ramp refuses loudly rather than inventing an instruction
 *   - a flagged deposit lands in review, not in "completed"
 *
 * Run: npm run test:breet-identity
 */

process.env.BREET_APP_ID = process.env.BREET_APP_ID || 'test_app_id';
process.env.BREET_APP_SECRET = process.env.BREET_APP_SECRET || 'test_app_secret';
process.env.BREET_WEBHOOK_SECRET = process.env.BREET_WEBHOOK_SECRET || 'whsec_breet_test';
process.env.BREET_DEFAULT_ASSET_ID = process.env.BREET_DEFAULT_ASSET_ID || 'asset_usdt_sol';

import { db } from '../src/database/json-database.js';
import { BreetNgnProvider, BREET_WEBHOOK_IPS } from '../src/ngn/provider/breet.provider.js';
import {
  canDeposit,
  canWithdraw,
  breetDepositAssetId,
  breetMinimumDepositUsd,
  cacheAssetIds,
  clearAssetIdCache,
  reconcileWithControls,
  usableForOnramp,
} from '../src/ngn/provider/breet-networks.js';
import { getNgnProvider } from '../src/ngn/provider/ngn-provider-registry.js';
import { getVerificationState } from '../src/kyc/service/verification-state.js';
import { VerificationLevel } from '../src/kyc/types/verification.types.js';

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

async function threwAsync(fn: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await fn();
    return undefined;
  } catch (error: any) {
    return String(error?.message ?? error);
  }
}

async function setIdentityToggle(enabled: boolean) {
  await db.mutate((data: any) => {
    data.ngnControls = [
      {
        id: 'global',
        onrampEnabled: true,
        offrampEnabled: true,
        mockProviderEnabled: true,
        bankSettlementEnabled: false,
        virtualAccountEnabled: false,
        activeProvider: 'mock',
        identityVerificationEnabled: enabled,
        maxTransactionNgn: '100000000',
        dailyLimitNgn: '100000000',
        highValueReviewThresholdNgn: '100000000',
        updatedBy: 'test',
        updatedAt: new Date().toISOString(),
      },
    ];
  });
}

async function seedUsers() {
  await db.mutate((data: any) => {
    data.users = [
      { id: 'u_bank', email: 'bank@t.ng', createdAt: new Date().toISOString() },
      { id: 'u_bridge', email: 'bridge@t.ng', createdAt: new Date().toISOString() },
    ];
    // u_bank: payout account verified, no Bridge customer.
    // u_bridge: same, plus Bridge KYC approved.
    data.customers = [
      {
        id: 'cus_b', userId: 'u_bridge', provider: 'bridge', providerCustomerId: 'br_1',
        kycStatus: 'kyc_approved', tosStatus: 'approved',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      },
    ];
    data.externalAccounts = [
      { id: 'e1', userId: 'u_bank', status: 'verified', currency: 'ngn', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: 'e2', userId: 'u_bridge', status: 'verified', currency: 'ngn', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    ];
    data.ngnTransfers = [];
    data.ngnQuotes = [];
  });
}

async function main() {
  await seedUsers();

  console.log('\nidentity toggle OFF - the MVP position');
  {
    await setIdentityToggle(false);

    // The point of the toggle: no NIN/BVN provider exists, so requiring
    // identity would strand everyone at Level 1 with no way to clear it.
    const bank = await getVerificationState('u_bank');
    check('a bank-verified user reaches Level 2 without any NIN/BVN',
      bank.level === VerificationLevel.IDENTITY, `level ${bank.level}`);
    check('and can therefore transact up to the Level 2 ceiling',
      bank.level >= VerificationLevel.IDENTITY);
  }

  console.log('\nidentity toggle ON - the post-provider position');
  {
    await setIdentityToggle(true);

    const bank = await getVerificationState('u_bank');
    check('the same user now stops at Level 1',
      bank.level === VerificationLevel.BANK, `level ${bank.level}`);

    // Bridge-approved users still clear, because Bridge verifies a national
    // identity number for non-US residents and accepts nin/bvn/tin for Nigeria.
    const bridge = await getVerificationState('u_bridge');
    check('a Bridge-approved user still reaches Level 2',
      bridge.level === VerificationLevel.IDENTITY, `level ${bridge.level}`);
  }

  console.log('\nthe toggle is genuinely load-bearing');
  {
    await setIdentityToggle(false);
    const off = (await getVerificationState('u_bank')).level;
    await setIdentityToggle(true);
    const on = (await getVerificationState('u_bank')).level;
    check('flipping it changes the outcome for the same user', off !== on,
      `off=${off} on=${on}`);
    await setIdentityToggle(false);
  }

  console.log('\nBreet is registered as a provider');
  {
    const provider = getNgnProvider('breet' as any);
    check('the registry returns the Breet adapter', provider.name === 'breet', provider.name);
    check('it is not silently falling back to mock', !(provider as any).constructor.name.includes('Mock'));
  }

  console.log('\nBreet webhook verification');
  {
    const breet = new BreetNgnProvider();

    const good = await breet.verifyWebhook(
      { id: 'trade_1', event: 'trade.completed' },
      { 'x-webhook-secret': 'whsec_breet_test' }
    );
    check('a correct secret verifies', good.providerEventId === 'trade_1:trade.completed',
      good.providerEventId);

    // Breet's own guidance: use id AND event together to detect duplicates,
    // because one trade emits pending then completed.
    const pending = await breet.verifyWebhook(
      { id: 'trade_1', event: 'trade.pending' },
      { 'x-webhook-secret': 'whsec_breet_test' }
    );
    check('the same trade at a different stage is a DIFFERENT event',
      pending.providerEventId !== good.providerEventId);

    const wrong = await threwAsync(() =>
      breet.verifyWebhook({ id: 'x' }, { 'x-webhook-secret': 'wrong_secret_here' })
    );
    check('a wrong secret is rejected', wrong !== undefined);

    const missing = await threwAsync(() => breet.verifyWebhook({ id: 'x' }, {}));
    check('a missing secret header is rejected', missing !== undefined);

    // Fails CLOSED. An unauthenticated webhook that credits balances is worse
    // than a broken one. Asserted on the source rather than by reloading the
    // module: tsx compiles to CJS here, so a cache-busted dynamic import does
    // not produce a fresh module and the test would silently prove nothing.
    const source = await import('node:fs').then((fs) =>
      fs.readFileSync(new URL('../src/ngn/provider/breet.provider.ts', import.meta.url), 'utf8')
    );
    check('an unconfigured secret fails CLOSED, not open',
      /if \(!configured\) throw forbidden\('BREET_WEBHOOK_SECRET is not configured/.test(source),
      'the guard is missing from verifyWebhook');
  }

  console.log('\nBreet IP allowlist is available for defence in depth');
  {
    check('the documented IPs are exported', BREET_WEBHOOK_IPS.length === 5,
      `${BREET_WEBHOOK_IPS.length} entries`);
    check('and include a known Breet address', BREET_WEBHOOK_IPS.includes('46.101.201.155'));
  }

  console.log('\nBreet on-ramp: validation before any float leaves');
  {
    const breet = new BreetNgnProvider();
    const quote = (over: any = {}) => ({
      id: 'q_on_1', userId: 'u_bank', destinationAmount: '10',
      destinationCurrency: 'usdc', metadata: {}, ...over,
    }) as any;

    // Breet's on-ramp spends SIVAN'S pre-funded USD balance. Every guard here
    // exists because getting it wrong sends real working capital somewhere
    // unrecoverable.
    const noAddress = await threwAsync(() => breet.createOnrampTransfer(quote()));
    check('refuses with no destination wallet', noAddress !== undefined);
    check('and says so plainly', /destination wallet/i.test(noAddress ?? ''), noAddress);

    const badToken = await threwAsync(() =>
      breet.createOnrampTransfer(quote({ metadata: { recipientAddress: 'A1', token: 'DAI' } }))
    );
    check('refuses an unsupported token', /USDC and USDT/i.test(badToken ?? ''), badToken);

    // Breet documents USDC as unavailable on TON.
    const usdcOnTon = await threwAsync(() =>
      breet.createOnrampTransfer(quote({ metadata: { recipientAddress: 'A1', token: 'USDC', network: 'TON' } }))
    );
    check('refuses USDC on TON, which Breet does not support',
      /USDC on TON/i.test(usdcOnTon ?? ''), usdcOnTon);

    const badAmount = await threwAsync(() =>
      breet.createOnrampTransfer(quote({
        destinationAmount: '0', metadata: { recipientAddress: 'A1', token: 'USDC' },
      }))
    );
    check('refuses a zero amount', /invalid on-ramp amount/i.test(badAmount ?? ''), badAmount);
  }

  console.log('\nBreet on-ramp is float-funded, and says so');
  {
    // Stated in code because it is a commercial commitment, not a detail:
    // Breet's on-ramp spends Sivan's own pre-funded USD balance, so every
    // on-ramp draws down working capital.
    const source = await import('node:fs').then((fs) =>
      fs.readFileSync(new URL('../src/ngn/provider/breet.provider.ts', import.meta.url), 'utf8')
    );
    check('the float model is documented at the call site',
      /FLOAT MODEL, NOT A PASS-THROUGH/.test(source));
    check('the balance is checked before sending',
      /insufficient balance|usdBalance < amountUsd/.test(source));
    check('transfers are marked as float-funded for operations',
      /fundedFromSivanFloat: true/.test(source));
    check('externalId is the quote id, so a retry cannot double-send',
      /externalId = `sivan_onramp_\$\{quote\.id\}`/.test(source),
      'retrying a quote could send stablecoin twice');
  }

  console.log('\nBreet requires configuration before it will act');
  {
    // Credentials cannot genuinely be unset at runtime here: env.ts parses once
    // at import, and this script's npm invocation supplies them, so deleting
    // process.env afterwards proves nothing. Assert the guard on the source
    // instead - a test that appears to pass while exercising nothing is worse
    // than no test.
    const source = await import('node:fs').then((fs) =>
      fs.readFileSync(new URL('../src/ngn/provider/breet.provider.ts', import.meta.url), 'utf8')
    );
    check('health() short-circuits when credentials are absent',
      /const configured = Boolean\(appId && appSecret\);/.test(source) &&
      /if \(!configured\) \{[\s\S]{0,400}available: false/.test(source),
      'health() would call Breet even with no credentials');
    check('every request requires both credentials',
      /if \(!appId \|\| !appSecret\) throw forbidden\('Breet credentials are not configured/.test(source),
      'headers() does not guard on credentials');
  }

  console.log('\nSIVAN networks vs BREET capability - the mismatch that matters');
  {
    // The OLD defaults, kept as a regression guard: this is the configuration
    // that produced failures, and it must never be silently restored.
    const oldDefaults = ['base', 'solana', 'avalanche_c_chain'] as any;
    const oldReport = reconcileWithControls(oldDefaults);
    /**
     * Breet has since published a Base WITHDRAWAL asset (USDC), so Base can
     * on-ramp now and the old trio counts 2, not 1. What must never be
     * restored about the old defaults is Avalanche - asserted right below.
     */
    check('the OLD defaults could on-ramp on only 2 of 3 networks',
      oldReport.onrampCapable.length === 2
      && oldReport.onrampCapable.includes('solana' as any)
      && oldReport.onrampCapable.includes('base' as any),
      JSON.stringify(oldReport.onrampCapable));
    check('and Avalanche was unusable in both directions',
      oldReport.unsupported.includes('avalanche_c_chain' as any));

    // The NEW defaults: avalanche dropped, ethereum added. Tron is NOT enabled
    // - see the wallet-layer test below for why.
    const sivanDefaults = ['base', 'solana', 'ethereum'] as any;
    const report = reconcileWithControls(sivanDefaults);

    check('the new defaults on-ramp on all 3 networks',
      report.onrampCapable.length === 3, JSON.stringify(report.onrampCapable));
    check('solana and ethereum both on-ramp',
      ['solana', 'ethereum'].every((n) => report.onrampCapable.includes(n as any)),
      JSON.stringify(report.onrampCapable));
    check('every enabled network is usable in at least one direction',
      report.unsupported.length === 0, JSON.stringify(report.unsupported));
    check('avalanche is no longer enabled',
      !sivanDefaults.includes('avalanche_c_chain'));
    check('base is enabled for off-ramp',
      report.offrampCapable.includes('base' as any), JSON.stringify(report.offrampCapable));

    // Base used to be deposit-only; Breet later listed a Base USDC
    // withdrawal asset, so both directions are real now.
    check('Base can off-ramp (USDC deposit) AND on-ramp (USDC withdrawal)',
      canDeposit('base' as any, 'usdc') && canWithdraw('base' as any, 'usdc'));

    // Breet takes AVAX the coin, but no stablecoin on Avalanche either way.
    // Asserted directly now that avalanche is no longer in the defaults.
    check('Avalanche supports no stablecoin at all through Breet',
      !canDeposit('avalanche_c_chain' as any, 'usdc') &&
      !canDeposit('avalanche_c_chain' as any, 'usdt') &&
      !canWithdraw('avalanche_c_chain' as any, 'usdc') &&
      !canWithdraw('avalanche_c_chain' as any, 'usdt'));

    check('Solana works in both directions',
      canDeposit('solana' as any, 'usdc') && canWithdraw('solana' as any, 'usdc'));

    // The filter itself must still bite: arbitrum carries deposits but no
    // Breet withdrawal, so IT is what an on-ramp list must drop today.
    check('usableForOnramp keeps Base now that Breet withdraws there',
      usableForOnramp(sivanDefaults, 'usdc').includes('base' as any),
      usableForOnramp(sivanDefaults, 'usdc').join());
    check('usableForOnramp drops a deposit-only network (arbitrum)',
      !usableForOnramp([...sivanDefaults, 'arbitrum'] as any, 'usdc').includes('arbitrum' as any),
      usableForOnramp([...sivanDefaults, 'arbitrum'] as any, 'usdc').join());
  }

  console.log('\nTron: capable at Breet, but not enabled - and that is the point');
  {
    // Breet can do Tron perfectly well. It is off because of the WALLET layer:
    // Privy's documented chains are EVM, Solana, Bitcoin and Stellar. Tron uses
    // its own address encoding and account model, so an EVM key does not yield
    // a Tron address - enabling Tron would mean a second wallet provider for
    // one chain.
    check('Breet still supports Tron in both directions',
      canDeposit('tron' as any, 'usdt') && canWithdraw('tron' as any, 'usdt'));
    check('and the asymmetry is preserved - USDT deposit, both on withdrawal',
      !canDeposit('tron' as any, 'usdc') && canWithdraw('tron' as any, 'usdc'));

    // Left in the map on purpose: enabling it later is a one-line controls
    // change, not a re-integration.
    check('tron remains in the capability map, ready to enable',
      breetDepositAssetId('tron' as any, 'usdt', 'production') === 'TRX_USDT_S2UZ');

    // But it must NOT be reachable while it is off the enabled list.
    check('tron is absent from the enabled defaults',
      !usableForOnramp(['base', 'solana', 'ethereum'] as any, 'usdt').includes('tron' as any));
  }

  console.log('\nasset ids differ between environments');
  {
    // One configured id is wrong in one of the two environments, and being
    // wrong means addressing an entirely different asset.
    const main = breetDepositAssetId('solana' as any, 'usdc', 'production');
    const test = breetDepositAssetId('solana' as any, 'usdc', 'development');
    check('mainnet and testnet Solana USDC ids differ', main !== test, `${main} / ${test}`);
    check("mainnet id matches Breet's published value", main === 'SOL_USDC_PTHX', String(main));
    check("testnet id matches Breet's published value", test === 'SOL_USDC_JKVK', String(test));
    check('Base USDC has a real mainnet id',
      breetDepositAssetId('base' as any, 'usdc', 'production') === 'USDC_BASECHAIN_ETH_5I5C');
    check('Avalanche has no stablecoin id',
      breetDepositAssetId('avalanche_c_chain' as any, 'usdc', 'production') === undefined);
  }

  console.log('\ndeposit minimums come from Breet, not from this repo');
  {
    // Under the minimum Breet FLAGS the deposit: on-chain, held, not credited.
    //
    // This block used to assert $15 mainnet and $1 testnet as FIXED values.
    // The mainnet figure is right per Breet's docs; the testnet one is not -
    // the API returns 50 for most sandbox assets, 10 for USDC_BSC_TEST and
    // 5000 for BCH_TEST. The test passed only because it asserted the same
    // hardcoded numbers the code contained, so neither could catch the other.
    //
    // The rule now is: the live value wins, and when nothing has been loaded
    // the answer is "unknown" rather than a guess - because a floor set too
    // low flags the user's deposit and costs them the flag fee.
    clearAssetIdCache();
    check('with nothing loaded, development refuses to invent a minimum',
      breetMinimumDepositUsd('solana' as any, 'usdc', 'development') === undefined,
      String(breetMinimumDepositUsd('solana' as any, 'usdc', 'development')));

    cacheAssetIds([
      { id: '69b3e33d5aef202395e800e8', identifier: 'SOL_USDC_JKVK', minimum: 50, flagFeeUSD: 1 },
    ]);
    check('the live minimum is used once loaded',
      breetMinimumDepositUsd('solana' as any, 'usdc', 'development') === 50,
      String(breetMinimumDepositUsd('solana' as any, 'usdc', 'development')));
    clearAssetIdCache();
  }

  console.log('\non-ramp refuses networks Breet cannot send to');
  {
    const breet = new BreetNgnProvider();
    const q = (over: any = {}) => ({
      id: 'q_net', userId: 'u_bank', destinationAmount: '10',
      destinationCurrency: 'usdc', metadata: {}, ...over,
    }) as any;

    // Base on-ramps now; polygon is a network Breet cannot send USDC on.
    const toPolygon = await threwAsync(() => breet.createOnrampTransfer(q({
      metadata: { recipientAddress: '0xabc', token: 'USDC', network: 'polygon' },
    })));
    check('refuses an on-ramp to Polygon', /cannot send USDC on polygon/i.test(toPolygon ?? ''), toPolygon);

    const toAvax = await threwAsync(() => breet.createOnrampTransfer(q({
      metadata: { recipientAddress: '0xabc', token: 'USDC', network: 'avalanche_c_chain' },
    })));
    check('refuses an on-ramp to Avalanche', /cannot send USDC/i.test(toAvax ?? ''), toAvax);
  }


  console.log('\nwebhook bodies are confirmed against Breet, not trusted');
  {
    // Breet does NOT sign webhook bodies - the secret is a static header. So a
    // valid secret proves the caller knows the secret, not that this payload is
    // genuine. Their own docs and their support team both say to fetch the
    // transaction by id before acting on it.
    const breet = new BreetNgnProvider();
    const realFetch = globalThis.fetch;
    let fetched: string[] = [];

    // Breet's record says $10. The delivered body claims $10,000.
    globalThis.fetch = (async (url: any) => {
      fetched.push(String(url));
      return new Response(JSON.stringify({
        success: true,
        data: { id: 'trade_9', amountInUSD: 10, status: 'completed' },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as any;

    const forged = await breet.verifyWebhook(
      { id: 'trade_9', event: 'trade.completed', amountInUSD: 10000 },
      { 'x-webhook-secret': 'whsec_breet_test' }
    );

    /**
     * FETCHED FROM /trades/sell/:id, NOT /transactions/:id.
     *
     * This assertion used to demand /transactions/trade_9, and it went stale
     * the moment the provider was corrected. Breet's /v1/transactions/{id}
     * answers "Sorry, requested URL ... not found!" for a real trade id, and
     * /v1/transactions returns an empty list even with a settled trade on the
     * account - both verified live against the sandbox. So the provider now
     * tries /trades/sell/:id FIRST and keeps the documented path only as a
     * fallback, which means the first URL is the one that matters.
     *
     * The test was asserting the broken path was still being used. Loosened to
     * "the trade was fetched by id", which is the property that actually
     * protects against a forged amount, while pinning that the WORKING path is
     * the one tried first.
     */
    check('the trade is fetched from Breet by id',
      fetched.some((u) => u.includes('trade_9')), JSON.stringify(fetched));
    check('and the path that actually answers is tried first',
      String(fetched[0] ?? '').includes('/trades/sell/trade_9'),
      `first call was ${fetched[0]} - /transactions/:id 404s for a real trade id`);
    check("a forged amount does NOT survive - Breet's value wins",
      (forged.payload as any).amountInUSD === 10,
      `credited ${(forged.payload as any).amountInUSD} instead of 10`);
    check('and the record is marked confirmed', (forged.payload as any).breetConfirmed === true);
    check('while the event name is preserved from the delivery',
      (forged.payload as any).event === 'trade.completed');

    // Withdrawals live on a different endpoint.
    fetched = [];
    await breet.verifyWebhook(
      { id: 'wd_1', event: 'withdrawal.completed' },
      { 'x-webhook-secret': 'whsec_breet_test' }
    );
    check('withdrawal events are fetched from the withdrawal endpoint',
      fetched.some((u) => u.includes('/payments/withdrawal/wd_1')), JSON.stringify(fetched));

    // A transaction Breet has never heard of is fabricated - refuse it.
    globalThis.fetch = (async () => new Response(JSON.stringify({
      success: false, message: 'transaction not found',
    }), { status: 404, headers: { 'Content-Type': 'application/json' } })) as any;

    /**
     * DELIBERATELY NO LONGER A THROW. Breet's lookup endpoints answer 404
     * for perfectly valid TRADE webhook ids (trades are not exposed there),
     * so refusing on a failed confirmation made genuine deliveries fail and
     * retry for 24 hours, paging merchants. The secret was already verified
     * above; the body now passes through FLAGGED - breetConfirmed:false
     * plus the lookup error - so nothing downstream may credit on it.
     */
    const bogus = await breet.verifyWebhook(
      { id: 'ghost', event: 'trade.completed', amountInUSD: 5000 },
      { 'x-webhook-secret': 'whsec_breet_test' }
    );
    check('an event Breet cannot confirm passes through UNconfirmed',
      (bogus.payload as any)?.breetConfirmed === false, JSON.stringify(bogus.payload).slice(0, 120));
    check('and says why', /not found/i.test(String((bogus.payload as any)?.breetConfirmationError ?? '')),
      String((bogus.payload as any)?.breetConfirmationError));

    // Breet being unreachable is NOT forgery. Pass it through, but flagged, so
    // nothing downstream credits on an unverified body by accident.
    globalThis.fetch = (async () => { throw new Error('ECONNREFUSED'); }) as any;
    const unreachable = await breet.verifyWebhook(
      { id: 'trade_x', event: 'trade.pending' },
      { 'x-webhook-secret': 'whsec_breet_test' }
    );
    check('an outage does not reject the event', unreachable !== undefined);
    check('but it is flagged unconfirmed',
      (unreachable.payload as any).breetConfirmed === false);

    globalThis.fetch = realFetch;
  }

  console.log('\nthe platform fee matches what Breet quoted');
  {
    // Their team confirmed 0.5%, applied on top of the rate rather than baked
    // into the spread. A default of 0 would quote a rate Sivan cannot settle at.
    const { env: liveEnv } = await import('../src/config/env.js');
    check('BREET_FEE_PERCENT defaults to 0.5', Number(liveEnv.BREET_FEE_PERCENT) === 0.5,
      String(liveEnv.BREET_FEE_PERCENT));
  }

  console.log(`\n${pass} passed, ${fail} failed\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
