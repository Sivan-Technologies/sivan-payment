import assert from 'node:assert/strict';
import {
  CngnTreasuryBridgeService,
  CngnBridgeError,
  ERC20_TRANSFER_TOPIC,
} from '../src/offramp/service/cngn-treasury-bridge.service.js';
import { CngnUtilitiesService, CELO_CNGN_MAINNET } from '../src/offramp/service/cngn-utilities.service.js';

const TREASURY = '0x46eFfe0409BFE99b0435e7bb7219DC6586612345';
const SENDER = '0x1111111111111111111111111111111111111111';
const TX_HASH_1 = '0x' + 'aa'.repeat(32);
const TX_HASH_2 = '0x' + 'bb'.repeat(32);

function makeTransferReceipt(amountRaw: bigint, logIndex = 0) {
  const fromTopic = '0x' + SENDER.slice(2).toLowerCase().padStart(64, '0');
  const toTopic = '0x' + TREASURY.slice(2).toLowerCase().padStart(64, '0');
  return {
    status: '0x1',
    blockNumber: '0x100',
    logs: [
      {
        address: CELO_CNGN_MAINNET,
        topics: [ERC20_TRANSFER_TOPIC, fromTopic, toTopic],
        data: '0x' + amountRaw.toString(16).padStart(64, '0'),
        logIndex: '0x' + logIndex.toString(16),
      },
    ],
  };
}

async function run() {
  process.env.CELO_CNGN_TREASURY_ADDRESS = TREASURY;

  let currentReceipt = makeTransferReceipt(1100_000000n, 0);
  const credits: Array<{ userId: string; amountNgn: number; intentId: string }> = [];
  let fulfillCalls = 0;
  let forceFulfillFailure = false;

  const bridge = new CngnTreasuryBridgeService({
    useMemoryStore: true,
    rpcCall: async <T = any>(method: string): Promise<T> => {
      if (method === 'eth_getTransactionReceipt') return currentReceipt as T;
      if (method === 'eth_getBlockByNumber') {
        const nowSec = Math.floor(Date.now() / 1000) + 5;
        return { timestamp: '0x' + nowSec.toString(16) } as T;
      }
      return null as T;
    },
    evaluateFraud: async () => ({ verdict: 'allow', riskScore: 5 } as any),
  });

  await bridge.upsertPartnerProfile({
    partnerKeyId: 'partner_1',
    developerName: 'Test Agent',
    projectName: 'Sivan Hackathon Agent',
    kycTier: 1,
    approvedWallets: [SENDER.toLowerCase()],
    dailyCapNgn: 100000,
    partnerStatus: 'active',
    approvedBy: 'admin',
  });

  const utilities = new CngnUtilitiesService({
    useMemoryStore: true,
    bridge,
    verifyTarget: async (serviceType) => ({
      customerName: serviceType === 'electricity' ? 'SAMSON MICHEAL (IKEDC)' : undefined,
    }),
    evaluateFraud: async () => ({ verdict: 'allow', riskScore: 5 } as any),
    creditUserNgn: async ({ userId, amountNgn, intentId }) => {
      credits.push({ userId, amountNgn, intentId });
    },
    fulfillUtility: async (intent) => {
      fulfillCalls += 1;
      if (forceFulfillFailure) {
        throw new Error('DISCO_TIMEOUT');
      }
      return {
        receiptRef: `RCPT-${intent.id}`,
        token: intent.serviceType === 'electricity' ? '4412-9981-2230-1184-5520' : undefined,
      };
    },
  });

  // 1. Default Kill-Switch OFF must reject live utility intents (503 CNGN_UTILITIES_PAUSED)
  await assert.rejects(
    () =>
      utilities.createUtilityIntent({
        environment: 'live',
        partnerKeyId: 'partner_1',
        serviceType: 'electricity',
        amountNgn: 1000,
        targetPayload: { meterNumber: '12345678901', disco: 'IKEDC' },
      }),
    (e: any) => e instanceof CngnBridgeError && e.code === 'CNGN_UTILITIES_PAUSED'
  );

  // 2. Enable Master cNGN Utilities Kill-Switch in Agent Settings (independent of bridgeEnabled)
  const settings = await bridge.updateSettings({ cngnUtilitiesEnabled: true }, 'founder');
  assert.equal(settings.cngnUtilitiesEnabled, true);
  assert.equal(settings.utilityConfig.electricity.feeNgn, 100);
  assert.equal(settings.utilityConfig.electricity.minCngn, 1000);
  assert.equal(settings.utilityConfig.cable.feeNgn, 100);
  assert.equal(settings.utilityConfig.cable.minCngn, 1000);
  assert.equal(settings.utilityConfig.betting.feeNgn, 100);
  assert.equal(settings.utilityConfig.betting.minCngn, 1000);
  assert.equal(settings.utilityConfig.airtime.feeNgn, 0);
  assert.equal(settings.utilityConfig.airtime.minCngn, 100);

  // 3. Enforce 1,000 cNGN minimum for electricity
  await assert.rejects(
    () =>
      utilities.createUtilityIntent({
        environment: 'live',
        partnerKeyId: 'partner_1',
        serviceType: 'electricity',
        amountNgn: 500,
        targetPayload: { meterNumber: '12345678901', disco: 'IKEDC' },
      }),
    (e: any) => e instanceof CngnBridgeError && e.code === 'AMOUNT_BELOW_MIN'
  );

  // 4. Create 1,000 NGN Electricity intent -> expects 1,100 cNGN (1,000 bill + 100 fee)
  const elecIntent = await utilities.createUtilityIntent({
    environment: 'live',
    partnerKeyId: 'partner_1',
    serviceType: 'electricity',
    amountNgn: 1000,
    targetPayload: { meterNumber: '12345678901', disco: 'IKEDC', meterType: 'prepaid' },
  });
  assert.equal(elecIntent.billAmountNgn, 1000);
  assert.equal(elecIntent.feeNgn, 100);
  assert.equal(elecIntent.totalCngn, 1100);
  assert.equal(elecIntent.expectedCngnRaw, '1100000000');
  assert.equal(elecIntent.verifiedCustomerName, 'SAMSON MICHEAL (IKEDC)');

  // 5. Fire 10 simultaneous /confirm calls with the same TX_HASH_1 -> strictly 1 succeeds, 9 fail
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => utilities.confirmUtilityIntent(elecIntent.id, TX_HASH_1))
  );
  const ok = results.filter((r) => r.status === 'fulfilled');
  const fail = results.filter((r) => r.status === 'rejected');
  assert.equal(ok.length, 1, `Expected 1 fulfillment, got ${ok.length}`);
  assert.equal(fail.length, 9, `Expected 9 rejections, got ${fail.length}`);
  assert.equal(fulfillCalls, 1);
  assert.equal(credits.length, 1);
  const doneIntent = (ok[0] as PromiseFulfilledResult<any>).value;
  assert.equal(doneIntent.status, 'COMPLETED');
  assert.equal(doneIntent.electricityToken, '4412-9981-2230-1184-5520');

  // 6. Cross-endpoint replay test: TX_HASH_1 must be rejected on a second utility intent AND on bridge lock
  const intent2 = await utilities.createUtilityIntent({
    environment: 'live',
    partnerKeyId: 'partner_1',
    serviceType: 'airtime',
    amountNgn: 200,
    targetPayload: { phoneNumber: '08012345678', network: 'MTN' },
  });
  await assert.rejects(
    () => utilities.confirmUtilityIntent(intent2.id, TX_HASH_1),
    (e: any) => e instanceof CngnBridgeError && e.code === 'TX_ALREADY_REDEEMED'
  );
  await assert.rejects(
    () => bridge.acquireCrossEndpointTxLock(TX_HASH_1.toLowerCase(), 0, 'payout', 'fake_payout'),
    (e: any) => e instanceof CngnBridgeError && e.code === 'TX_ALREADY_REDEEMED'
  );

  // 7. Provider failure safety: credit stays in user NGN balance and status becomes FAILED_REFUNDED_TO_NGN_BALANCE
  forceFulfillFailure = true;
  currentReceipt = makeTransferReceipt(200_000000n, 0);
  const failedResult = await utilities.confirmUtilityIntent(intent2.id, TX_HASH_2);
  assert.equal(failedResult.status, 'FAILED_REFUNDED_TO_NGN_BALANCE');
  assert.equal(credits.length, 2, 'billAmountNgn must remain safely credited to user NGN balance on provider failure');

  console.log('ALL_CNGN_UTILITIES_CONCURRENCY_AND_REPLAY_TESTS_PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
