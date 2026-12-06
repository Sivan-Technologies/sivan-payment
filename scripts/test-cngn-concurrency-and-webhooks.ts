import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NombaBankingRailAdapter } from '../src/banking-rail/adapters/nomba.adapter.js';
import {
  CngnTreasuryBridgeService,
  CngnBridgeError,
  ERC20_TRANSFER_TOPIC,
} from '../src/offramp/service/cngn-treasury-bridge.service.js';
import { CELO_CNGN_MAINNET } from '../src/wallets/celo/celo-rpc.js';

function padTopic(addr: string): string {
  return `0x${addr.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`;
}

function toHexAmount(val: bigint): string {
  return `0x${val.toString(16).padStart(64, '0')}`;
}

async function run() {
  // ── 1. Nomba v1.0.0 HmacSHA256 Canonical Signature + payout_success Parsing ──
  process.env.NOMBA_WEBHOOK_SECRET = 'nomba_test_secret_key_v1';
  const nomba = new NombaBankingRailAdapter();
  const ts = '2026-11-29T03:15:45Z';
  const webhookPayload = {
    event_type: 'payout_success',
    requestId: 'e7f6f878-41c2-4180-b1c3-5c1ee3e41691',
    data: {
      merchant: {
        walletId: '6a3e8bdb95c2b993831ca612',
        walletBalance: 964.91,
        userId: '1dc450d3-7a92-48dd-8276-342eddb062c0',
      },
      transaction: {
        transactionId: 'tx_nomba_12345',
        merchantTxRef: 'SIV-CNGN-CONCURRENCY-REF-1',
        type: 'transfer',
        time: '2026-11-29T03:15:44Z',
        responseCode: 'null',
        status: 'SUCCESS',
        transactionAmount: 4850,
      },
    },
  };
  const rawBody = Buffer.from(JSON.stringify(webhookPayload), 'utf8');
  const canonicalV1 = [
    'payout_success',
    'e7f6f878-41c2-4180-b1c3-5c1ee3e41691',
    '1dc450d3-7a92-48dd-8276-342eddb062c0',
    '6a3e8bdb95c2b993831ca612',
    'tx_nomba_12345',
    'transfer',
    '2026-11-29T03:15:44Z',
    '', // "null" normalized to ""
    ts,
  ].join(':');
  const validSig = crypto
    .createHmac('sha256', process.env.NOMBA_WEBHOOK_SECRET)
    .update(canonicalV1, 'utf8')
    .digest('base64');

  assert.equal(
    nomba.verifyWebhookSignature(rawBody, {
      'nomba-sig-value': validSig,
      'nomba-timestamp': ts,
      'nomba-signature-algorithm': 'HmacSHA256',
      'nomba-signature-version': '1.0.0',
    }),
    true,
    'Nomba v1.0.0 canonical HmacSHA256 signature must verify cleanly'
  );
  assert.equal(
    nomba.verifyWebhookSignature(rawBody, {
      'nomba-sig-value': 'tampered_signature_value==',
      'nomba-timestamp': ts,
    }),
    false,
    'Tampered Nomba signature must be rejected'
  );

  const parsedEvent = nomba.parseWebhookEvent(rawBody);
  assert.equal(parsedEvent.type, 'transfer.success');
  if (parsedEvent.type === 'transfer.success') {
    assert.equal(parsedEvent.providerRef, 'SIV-CNGN-CONCURRENCY-REF-1');
    assert.equal(parsedEvent.amountKobo, 485000);
  }

  // ── 2. 50-Concurrency Double-Spend Stress Test ──
  const TEST_TREASURY = '0x1111111111111111111111111111111111111111';
  const TEST_SENDER = '0x2222222222222222222222222222222222222222';
  process.env.CELO_CNGN_TREASURY_ADDRESS = TEST_TREASURY;

  let transferCalls = 0;
  const mockBlockTsSec = Math.floor(Date.now() / 1000) + 5;
  const mockReceipt = {
    status: '0x1',
    blockNumber: '0x20',
    logs: [
      {
        address: CELO_CNGN_MAINNET,
        logIndex: '0x0',
        topics: [ERC20_TRANSFER_TOPIC, padTopic(TEST_SENDER), padTopic(TEST_TREASURY)],
        data: toHexAmount(5000_000000n),
      },
    ],
  };

  const svc = new CngnTreasuryBridgeService({
    useMemoryStore: true,
    rpcCall: (async (method: string) => {
      if (method === 'eth_getTransactionReceipt') return mockReceipt;
      if (method === 'eth_getBlockByNumber') return { timestamp: `0x${mockBlockTsSec.toString(16)}` };
      return null;
    }) as any,
    resolveAccount: async (bankCode, accountNumber) => ({
      bankCode,
      accountNumber,
      accountName: 'CONCURRENCY TEST RECIPIENT',
    }),
    evaluateFraud: async () => ({
      evaluationId: 'frd_conc_ok',
      riskScore: 0,
      verdict: 'allow',
      reasons: [],
      factors: { ipRisk: 0, deviceRisk: 0, velocityRisk: 0, graphRisk: 0 },
      evaluatedAt: new Date().toISOString(),
    }),
    getAdapter: () =>
      ({
        createTransfer: async (input: any) => {
          transferCalls++;
          await new Promise((r) => setTimeout(r, 15));
          return {
            providerRef: input.providerRef,
            providerTransferId: `nomba_tx_${transferCalls}`,
            status: 'sent',
            amountKobo: input.amountKobo,
          };
        },
      }) as any,
    getAvailableFloatNgn: async () => 500_000,
  });

  await svc.updateSettings(
    {
      bridgeEnabled: true,
      dailyGlobalCapNgn: 5_000_000,
      defaultPartnerDailyCapNgn: 5_000_000,
      perRecipient24hCapNgn: 5_000_000,
    },
    'stress-test'
  );
  await svc.upsertPartnerProfile({
    partnerKeyId: 'key_stress_live',
    developerName: 'Stress Test',
    projectName: 'Concurrency Suite',
    kycTier: 1,
    approvedWallets: [TEST_SENDER],
    dailyCapNgn: 5_000_000,
    partnerStatus: 'active',
    approvedBy: 'founder',
  });

  // Create 50 distinct intents (distinct NUBANs so per-recipient cap doesn't block intent creation)
  const intents = [];
  for (let i = 0; i < 50; i++) {
    const nuban = String(8100000000 + i);
    intents.push(
      await svc.createPayoutIntent({
        environment: 'live',
        partnerKeyId: 'key_stress_live',
        cngnAmount: 5000,
        bankName: 'OPay',
        accountNumber: nuban,
      })
    );
  }

  // Fire 50 simultaneous confirms with the EXACT SAME celoTxHash
  const sharedTxHash = `0x${'cc'.repeat(32)}`;
  const results = await Promise.allSettled(
    intents.map((intent) => svc.confirmIntentWithTxHash(intent.id, sharedTxHash))
  );

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');

  assert.equal(fulfilled.length, 1, `Expected EXACTLY 1 winner out of 50 concurrent confirms, got ${fulfilled.length}`);
  assert.equal(rejected.length, 49, `Expected 49 rejections, got ${rejected.length}`);
  assert.equal(transferCalls, 1, `Expected EXACTLY 1 bank transfer dispatch, got ${transferCalls}`);

  for (const rej of rejected) {
    const reason = (rej as PromiseRejectedResult).reason;
    assert.ok(reason instanceof CngnBridgeError && reason.code === 'TX_ALREADY_REDEEMED');
  }

  // ── 3. Outbound Webhook Auto-Sync Transitions Winner to COMPLETED ──
  const winner = (fulfilled[0] as PromiseFulfilledResult<any>).value;
  assert.equal(winner.status, 'PAYOUT_PENDING_CONFIRMATION');

  const syncRes = await svc.handleOutboundTransferWebhook({
    provider: 'nomba',
    eventType: 'transfer.success',
    providerRef: winner.merchantTxRef,
  });
  assert.equal(syncRes.matched, true);
  assert.equal(syncRes.status, 'COMPLETED');

  // Verify stale failed webhook NEVER downgrades COMPLETED
  const staleRes = await svc.handleOutboundTransferWebhook({
    provider: 'nomba',
    eventType: 'transfer.failed',
    providerRef: winner.merchantTxRef,
  });
  assert.equal(staleRes.status, 'COMPLETED');

  console.log('ALL_50_CONCURRENCY_AND_NOMBA_WEBHOOK_TESTS_PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
