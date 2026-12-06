import assert from 'node:assert/strict';
import {
  CngnTreasuryBridgeService,
  ERC20_TRANSFER_TOPIC,
} from '../src/offramp/service/cngn-treasury-bridge.service.js';
import { CngnUtilitiesService, CELO_CNGN_MAINNET } from '../src/offramp/service/cngn-utilities.service.js';

const TREASURY = '0x46eFfe0409BFE99b0435e7bb7219DC6586612345';
const SENDER = '0x83ecb9f40bfac6cca29a6a96cab928fa32599878';
const TX_UTIL_FAIL = '0x' + '1'.repeat(64);
const TX_UTIL_TOPUP = '0x' + '2'.repeat(64);
const TX_PAYOUT_TIMEOUT = '0x' + '3'.repeat(64);
const TX_PAYOUT_REVERSED = '0x' + '4'.repeat(64);
const REFUND_TX_1 = '0x' + 'a'.repeat(64);
const REFUND_TX_2 = '0x' + 'b'.repeat(64);

function makeReceipt(valueRaw: bigint) {
  const fromTopic = '0x000000000000000000000000' + SENDER.slice(2).toLowerCase();
  const toTopic = '0x000000000000000000000000' + TREASURY.slice(2).toLowerCase();
  return {
    status: '0x1',
    blockNumber: '0x100',
    logs: [
      {
        address: CELO_CNGN_MAINNET,
        topics: [ERC20_TRANSFER_TOPIC, fromTopic, toTopic],
        data: '0x' + valueRaw.toString(16).padStart(64, '0'),
        logIndex: '0x0',
      },
    ],
  };
}

async function run() {
  process.env.CELO_CNGN_TREASURY_ADDRESS = TREASURY;

  const refundCalls: Array<{ intentId: string; senderWallet: string; receivedCngnRaw: string }> = [];
  let refundMode: 'REFUNDED' | 'PENDING_TOPUP' = 'REFUNDED';
  let refundSeq = 0;

  const receipts = new Map<string, any>([
    [TX_UTIL_FAIL, makeReceipt(1100_000000n)], // 1,000 bill + 100 fee = 1,100 cNGN
    [TX_UTIL_TOPUP, makeReceipt(100_000000n)],
    [TX_PAYOUT_TIMEOUT, makeReceipt(5000_000000n)],
    [TX_PAYOUT_REVERSED, makeReceipt(5000_000000n)],
  ]);

  let payoutMode: 'timeout' | 'success' = 'success';

  const bridge = new CngnTreasuryBridgeService({
    useMemoryStore: true,
    rpcCall: async (method, params) => {
      if (method === 'eth_getTransactionReceipt') return receipts.get(String(params[0]));
      if (method === 'eth_getBlockByNumber') {
        return { timestamp: '0x' + Math.floor((Date.now() + 5000) / 1000).toString(16) };
      }
      throw new Error(`Unexpected RPC ${method}`);
    },
    resolveAccount: async (bankCode, accountNumber) => ({
      bankCode,
      accountNumber,
      accountName: 'EXACT REFUND TEST',
    }),
    evaluateFraud: async () => ({
      verdict: 'allow',
      riskScore: 0.01,
      evaluationId: 'eval_ok',
      reasons: [],
      factors: { ipRisk: 0, deviceRisk: 0, velocityRisk: 0, graphRisk: 0 },
      evaluatedAt: new Date().toISOString(),
    }),
    getAvailableFloatNgn: async () => 500_000,
    getAdapter: (() => ({
      name: 'nomba',
      createTransfer: async () => {
        if (payoutMode === 'timeout') throw new Error('ETIMEDOUT');
        return { status: 'pending', providerRef: 'ref_rev_1', providerTransferId: 'pt_rev_1' };
      },
      getTransfer: async () => ({ status: 'pending', providerRef: 'ref_rev_1' }),
    })) as any,
    refundBroadcaster: async (params) => {
      refundCalls.push(params);
      if (refundMode === 'PENDING_TOPUP') {
        return { outcome: 'PENDING_TOPUP', amountRaw: params.receivedCngnRaw, error: 'Low treasury balance' };
      }
      refundSeq += 1;
      return {
        outcome: 'REFUNDED',
        txHash: refundSeq === 1 ? REFUND_TX_1 : REFUND_TX_2,
        amountRaw: params.receivedCngnRaw,
      };
    },
  });

  await bridge.updateSettings({ bridgeEnabled: true, cngnUtilitiesEnabled: true }, 'test');
  await bridge.upsertPartnerProfile({
    partnerKeyId: 'partner_refund_test',
    developerName: 'Test Partner',
    projectName: 'Refund Test',
    kycTier: 1,
    approvedWallets: [SENDER],
    dailyCapNgn: 100000,
    partnerStatus: 'active',
  });

  // 1. Utility failure refunds 100% EXACT receivedCngnRaw (1,100 cNGN including fee) to verified senderWallet
  const utilities = new CngnUtilitiesService({
    useMemoryStore: true,
    bridge,
    verifyTarget: async () => ({ customerName: 'Test Meter' }),
    evaluateFraud: async () => ({
      verdict: 'allow',
      riskScore: 0.01,
      evaluationId: 'eval_u',
      reasons: [],
      factors: { ipRisk: 0, deviceRisk: 0, velocityRisk: 0, graphRisk: 0 },
      evaluatedAt: new Date().toISOString(),
    }),
    fulfillUtility: async () => {
      throw new Error('VTpass provider down');
    },
    refundBroadcaster: async (params) => {
      refundCalls.push(params);
      if (refundMode === 'PENDING_TOPUP') {
        return { outcome: 'PENDING_TOPUP', amountRaw: params.receivedCngnRaw, error: 'Low treasury balance' };
      }
      refundSeq += 1;
      return {
        outcome: 'REFUNDED',
        txHash: refundSeq === 1 ? REFUND_TX_1 : REFUND_TX_2,
        amountRaw: params.receivedCngnRaw,
      };
    },
  });

  const uIntent1 = await utilities.createUtilityIntent({
    environment: 'live',
    partnerKeyId: 'partner_refund_test',
    userId: 'partner_refund_test',
    serviceType: 'electricity',
    amountNgn: 1000,
    targetPayload: { meterNumber: '12345678901', disco: 'EKEDC', meterType: 'prepaid' },
  });
  const uFailed1 = await utilities.confirmUtilityIntent(uIntent1.id, TX_UTIL_FAIL);
  assert.equal(uFailed1.status, 'FAILED_REFUNDED_ON_CHAIN');
  assert.equal(uFailed1.refundStatus, 'REFUNDED');
  assert.equal(uFailed1.refundAmountRaw, '1100000000'); // Exact 1,100 cNGN (no fee deducted!)
  assert.equal(uFailed1.refundTxHash, REFUND_TX_1);
  assert.equal(refundCalls[0].senderWallet, SENDER);

  // Single-flight: retrying already-refunded utility intent must NOT broadcast twice
  const uRetry = await utilities.refundFailedUtilityOnChain(uIntent1.id);
  assert.equal(uRetry.refundTxHash, REFUND_TX_1);
  assert.equal(refundCalls.length, 1);

  // 2. Insufficient Treasury balance blocks partial refund and marks PENDING_TOPUP
  refundMode = 'PENDING_TOPUP';
  const uIntent2 = await utilities.createUtilityIntent({
    environment: 'live',
    partnerKeyId: 'partner_refund_test',
    userId: 'partner_refund_test',
    serviceType: 'airtime',
    amountNgn: 100,
    targetPayload: { phoneNumber: '08102524846', network: 'MTN' },
  });
  const uPendingTopup = await utilities.confirmUtilityIntent(uIntent2.id, TX_UTIL_TOPUP);
  assert.equal(uPendingTopup.status, 'FAILED_REFUND_PENDING');
  assert.equal(uPendingTopup.refundStatus, 'PENDING_TOPUP');
  assert.equal(uPendingTopup.refundTxHash ?? null, null);

  // 3. Bank payout timeout (PAYOUT_UNKNOWN) must NEVER trigger refund
  refundMode = 'REFUNDED';
  payoutMode = 'timeout';
  const pTimeoutIntent = await bridge.createPayoutIntent({
    environment: 'live',
    partnerKeyId: 'partner_refund_test',
    cngnAmount: 5000,
    bankCode: '058',
    accountNumber: '0123456789',
    senderWallet: SENDER,
  });
  const pUnknown = await bridge.confirmIntentWithTxHash(pTimeoutIntent.id, TX_PAYOUT_TIMEOUT);
  assert.equal(pUnknown.status, 'PAYOUT_UNKNOWN');
  assert.ok(!pUnknown.refundStatus || pUnknown.refundStatus === 'NONE');
  assert.equal(refundCalls.length, 2); // No new refund call for PAYOUT_UNKNOWN

  // 4. Authoritative transfer.reversed webhook triggers exact full refund on-chain
  payoutMode = 'success';
  const pRevIntent = await bridge.createPayoutIntent({
    environment: 'live',
    partnerKeyId: 'partner_refund_test',
    cngnAmount: 5000,
    bankCode: '058',
    accountNumber: '0123456789',
    senderWallet: SENDER,
  });
  const pPending = await bridge.confirmIntentWithTxHash(pRevIntent.id, TX_PAYOUT_REVERSED);
  assert.equal(pPending.status, 'PAYOUT_PENDING_CONFIRMATION');
  const whRes = await bridge.handleOutboundTransferWebhook({
    provider: 'nomba',
    eventType: 'transfer.reversed',
    providerRef: pRevIntent.merchantTxRef,
  });
  assert.equal(whRes.status, 'PAYOUT_REVERSED');
  const pAfterRev = await bridge.getIntent(pRevIntent.id);
  assert.equal(pAfterRev?.refundStatus, 'REFUNDED');
  assert.equal(pAfterRev?.refundAmountRaw, '5000000000');
  assert.equal(pAfterRev?.refundTxHash, REFUND_TX_2);

  console.log('ALL_CNGN_EXACT_ONCHAIN_REFUND_TESTS_PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
