/**
 * Isolated unit tests for CngnTreasuryBridgeService (mocked Celo RPC, mocked banking rail, mocked fraud engine).
 * Verifies all 8 anti-fraud security invariants, bankName/bankCode resolution, unified flat fees, and sandbox mode.
 */
import assert from 'node:assert/strict';
import {
  CngnTreasuryBridgeService,
  CngnBridgeError,
  ERC20_TRANSFER_TOPIC,
} from '../src/offramp/service/cngn-treasury-bridge.service.js';
import { CELO_CNGN_MAINNET } from '../src/wallets/celo/celo-rpc.js';

const TEST_TREASURY = '0x1111111111111111111111111111111111111111';
const TEST_SENDER = '0x2222222222222222222222222222222222222222';
const FAKE_TOKEN = '0x9999999999999999999999999999999999999999';

function padTopic(addr: string): string {
  return '0x' + addr.replace(/^0x/, '').toLowerCase().padStart(64, '0');
}

function toHexAmount(raw: bigint): string {
  return '0x' + raw.toString(16).padStart(64, '0');
}

async function run() {
  process.env.CELO_CNGN_TREASURY_ADDRESS = TEST_TREASURY;

  let transferCalls = 0;
  let forceTimeout = false;
  let mockReceipt: any = null;
  let mockBlockTsSec = Math.floor(Date.now() / 1000) + 5;
  let mockFraudVerdict: 'allow' | 'step_up' | 'block' = 'allow';
  let mockFloat = 100_000;

  const mockAdapter: any = {
    name: 'nomba',
    createTransfer: async (input: any) => {
      transferCalls++;
      if (forceTimeout) throw new Error('ETIMEDOUT');
      return {
        providerRef: input.providerRef,
        providerTransferId: `NMB-${transferCalls}`,
        status: 'pending',
        amountKobo: input.amountKobo,
      };
    },
    getTransfer: async (providerRef: string) => ({
      providerRef,
      providerTransferId: 'NMB-CONFIRMED',
      status: 'success',
      amountKobo: 1975000,
    }),
  };

  const svc = new CngnTreasuryBridgeService({
    useMemoryStore: true,
    rpcCall: async (method) => {
      if (method === 'eth_getTransactionReceipt') return mockReceipt;
      if (method === 'eth_getBlockByNumber') return { timestamp: '0x' + mockBlockTsSec.toString(16) };
      return null;
    },
    resolveAccount: async (bankCode, accountNumber) => ({
      bankCode,
      accountNumber,
      accountName: 'JOSEPH DAMISA',
    }),
    getAdapter: () => mockAdapter,
    evaluateFraud: async () => ({
      evaluationId: 'frd_test_1',
      riskScore: mockFraudVerdict === 'block' ? 95 : 0,
      verdict: mockFraudVerdict,
      reasons: mockFraudVerdict === 'block' ? ['MULE_NUBAN_FAN_IN'] : ['STANDARD_LOW_RISK_BASELINE'],
      factors: { ipRisk: 0, deviceRisk: 0, velocityRisk: 0, graphRisk: 0 },
      evaluatedAt: new Date().toISOString(),
    }),
    getAvailableFloatNgn: async () => mockFloat,
  });

  // 1. Admin settings update + unified flat fees (150 / 250 / 350)
  await svc.updateSettings({ bridgeEnabled: true }, 'founder');
  const s = await svc.getSettings();
  assert.equal(svc.calculateUnifiedFee(5000, s), 150);
  assert.equal(svc.calculateUnifiedFee(20000, s), 250);
  assert.equal(svc.calculateUnifiedFee(50000, s), 350);

  // 2. Bank name resolution + ambiguous bank name rejection
  assert.equal(svc.resolveBankIdentifier(undefined, 'OPay').bankCode, '999992');
  await assert.rejects(
    async () => svc.resolveBankIdentifier(undefined, 'First'),
    (e: any) => e instanceof CngnBridgeError && e.code === 'AMBIGUOUS_BANK_NAME'
  );

  // 3. Sandbox mode simulates cleanly with zero live transfers
  const sbxIntent = await svc.createPayoutIntent({
    environment: 'sandbox',
    partnerKeyId: 'key_errand_sbx',
    cngnAmount: 5000,
    bankName: 'OPay',
    accountNumber: '8102524846',
  });
  const sbxDone = await svc.confirmIntentWithTxHash(sbxIntent.id, '0x' + 'a'.repeat(64));
  assert.equal(sbxDone.status, 'SANDBOX_SIMULATED');
  assert.equal(transferCalls, 0);

  // 4. Approve Tier 1 partner for live payouts
  await svc.upsertPartnerProfile({
    partnerKeyId: 'key_errand_live',
    developerName: 'Benjamin',
    projectName: 'Errand',
    kycTier: 1,
    selfNullifierHash: 'nullifier_123',
    approvedWallets: [TEST_SENDER],
    dailyCapNgn: 100000,
    partnerStatus: 'active',
  });

  // 5. Fraud engine block prevents intent creation
  mockFraudVerdict = 'block';
  await assert.rejects(
    () =>
      svc.createPayoutIntent({
        environment: 'live',
        partnerKeyId: 'key_errand_live',
        cngnAmount: 20000,
        bankName: 'OPay',
        accountNumber: '8102524846',
      }),
    (e: any) => e instanceof CngnBridgeError && e.code === 'FRAUD_BLOCKED'
  );
  mockFraudVerdict = 'allow';

  // 6. Low-float circuit breaker blocks intent when float < netPayout + 10,000
  mockFloat = 15_000;
  await assert.rejects(
    () =>
      svc.createPayoutIntent({
        environment: 'live',
        partnerKeyId: 'key_errand_live',
        cngnAmount: 20000,
        bankName: 'OPay',
        accountNumber: '8102524846',
      }),
    (e: any) => e instanceof CngnBridgeError && e.code === 'LOW_FLOAT_PAUSED'
  );
  mockFloat = 200_000;

  // 7. Create live intent (20,000 NGN -> 250 fee -> 19,750 net)
  const liveIntent = await svc.createPayoutIntent({
    environment: 'live',
    partnerKeyId: 'key_errand_live',
    cngnAmount: 20000,
    bankName: 'OPay',
    accountNumber: '8102524846',
    senderWallet: TEST_SENDER,
  });
  assert.equal(liveIntent.unifiedFeeNgn, 250);
  assert.equal(liveIntent.netPayoutNgn, 19750);

  const txHash1 = '0x' + '1'.repeat(64);

  // 7a. Reject fake cNGN token contract
  mockBlockTsSec = Math.floor(Date.now() / 1000) + 5;
  mockReceipt = {
    status: '0x1',
    blockNumber: '0x10',
    logs: [{ address: FAKE_TOKEN, logIndex: '0x0', topics: [ERC20_TRANSFER_TOPIC, padTopic(TEST_SENDER), padTopic(TEST_TREASURY)], data: toHexAmount(20000_000000n) }],
  };
  await assert.rejects(
    () => svc.confirmIntentWithTxHash(liveIntent.id, txHash1),
    (e: any) => e instanceof CngnBridgeError && e.code === 'NO_CANONICAL_CNGN_TRANSFER'
  );

  // 7b. Reject historical tx mined before intent creation
  mockBlockTsSec = Math.floor(Date.now() / 1000) - 3600;
  mockReceipt = {
    status: '0x1',
    blockNumber: '0x10',
    logs: [{ address: CELO_CNGN_MAINNET, logIndex: '0x0', topics: [ERC20_TRANSFER_TOPIC, padTopic(TEST_SENDER), padTopic(TEST_TREASURY)], data: toHexAmount(20000_000000n) }],
  };
  await assert.rejects(
    () => svc.confirmIntentWithTxHash(liveIntent.id, txHash1),
    (e: any) => e instanceof CngnBridgeError && e.code === 'HISTORICAL_TX_REJECTED'
  );

  // 7c. Reject underpayment (BigInt exact check)
  mockBlockTsSec = Math.floor(Date.now() / 1000) + 5;
  mockReceipt = {
    status: '0x1',
    blockNumber: '0x10',
    logs: [{ address: CELO_CNGN_MAINNET, logIndex: '0x0', topics: [ERC20_TRANSFER_TOPIC, padTopic(TEST_SENDER), padTopic(TEST_TREASURY)], data: toHexAmount(19999_999999n) }],
  };
  await assert.rejects(
    () => svc.confirmIntentWithTxHash(liveIntent.id, txHash1),
    (e: any) => e instanceof CngnBridgeError && e.code === 'UNDERPAYMENT_REJECTED'
  );

  // 7d. Valid tx with provider timeout -> stays PAYOUT_UNKNOWN, then reconciles cleanly to COMPLETED
  forceTimeout = true;
  mockReceipt = {
    status: '0x1',
    blockNumber: '0x10',
    logs: [{ address: CELO_CNGN_MAINNET, logIndex: '0x0', topics: [ERC20_TRANSFER_TOPIC, padTopic(TEST_SENDER), padTopic(TEST_TREASURY)], data: toHexAmount(20000_000000n) }],
  };
  const unknownRes = await svc.confirmIntentWithTxHash(liveIntent.id, txHash1);
  assert.equal(unknownRes.status, 'PAYOUT_UNKNOWN');
  assert.equal(transferCalls, 1);

  const reconciled = await svc.reconcileIntentStatus(liveIntent.id);
  assert.equal(reconciled.status, 'COMPLETED');

  // 8. Replay protection: submitting same txHash on a second intent fails with 409 TX_ALREADY_REDEEMED
  forceTimeout = false;
  const secondIntent = await svc.createPayoutIntent({
    environment: 'live',
    partnerKeyId: 'key_errand_live',
    cngnAmount: 20000,
    bankName: 'OPay',
    accountNumber: '8102524846',
  });
  await assert.rejects(
    () => svc.confirmIntentWithTxHash(secondIntent.id, txHash1),
    (e: any) => e instanceof CngnBridgeError && e.code === 'TX_ALREADY_REDEEMED'
  );

  // 9. Multi-Route pre-dispatch fallback (switches to 9psb when nomba float is low; single mode pauses)
  const floatMap: Record<string, number> = { nomba: 5000, '9psb': 250000 };
  const multiSvc = new CngnTreasuryBridgeService({
    useMemoryStore: true,
    getAdapter: (name) => ({ providerName: name || 'nomba' } as any),
    getAvailableFloatNgn: async (provider) => floatMap[provider] ?? 0,
  });
  await multiSvc.updateSettings(
    { routingMode: 'single', activePayoutProvider: 'nomba', lowFloatPauseNgn: 10000 },
    'founder'
  );
  await assert.rejects(
    () => multiSvc.selectPayoutProvider({ ...(multiSvc as any).memorySettings }, 20000),
    (e: any) => e instanceof CngnBridgeError && e.code === 'LOW_FLOAT_PAUSED'
  );
  const multiSettings = await multiSvc.updateSettings(
    { routingMode: 'multi', providerPriority: ['nomba', '9psb'], lowFloatPauseNgn: 10000 },
    'founder'
  );
  const chosenRail = await multiSvc.selectPayoutProvider(multiSettings, 20000);
  assert.equal(chosenRail, '9psb');

  // 10. Invalid / unresolvable account number returns 400 ACCOUNT_NOT_FOUND instead of 500
  const invalidAcctSvc = new CngnTreasuryBridgeService({
    useMemoryStore: true,
    resolveAccount: async () => {
      throw new Error('Could not resolve account name. Check the account number and bank code.');
    },
  });
  await assert.rejects(
    () =>
      invalidAcctSvc.createPayoutIntent({
        environment: 'sandbox',
        cngnAmount: 2000,
        bankName: 'OPay',
        accountNumber: '0000000000',
      }),
    (e: any) =>
      e instanceof CngnBridgeError &&
      e.statusCode === 400 &&
      e.code === 'ACCOUNT_NOT_FOUND'
  );

  console.log('ALL_CNGN_BRIDGE_SECURITY_TESTS_PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
