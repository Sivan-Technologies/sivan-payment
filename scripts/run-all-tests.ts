import { spawnSync } from 'node:child_process';
import path from 'node:path';

interface TestSuite {
  name: string;
  command: string;
  env?: Record<string, string>;
  /**
   * Needs a live external network (testnet RPC, vendor API) to mean
   * anything. Run only when RUN_LIVE_TESTNET_SUITES=true - on a hermetic
   * CI runner these suites would fail on connectivity, not correctness,
   * and a red that does not indicate a bug trains people to ignore red.
   */
  liveOnly?: boolean;
}

const TEST_SUITES: TestSuite[] = [
  {
    name: 'Frontend retirement dependency guard',
    command: 'node --import tsx scripts/test-frontend-retirement.ts',
  },
  {
    name: 'NGN Agreement Ledger (isolated embedded PostgreSQL)',
    command: 'node --import tsx scripts/test-ngn-agreement-ledger.ts',
  },
  {
    name: 'Build Isolation & Type Checks',
    command: 'tsx scripts/test-build-isolation.ts',
  },
  {
    /**
     * The only suite here that talks to a real vendor. It self-skips with
     * exit 0 when IDENTIFYORG_API_KEY is absent, so a machine without the
     * secret does not go red - and it refuses outright on an io_live_ key,
     * because those calls are metered and hit real identity records.
     *
     * It is worth the network dependency: every other IdentifyOrg assertion
     * stubs their PUBLISHED contract, and three of those documented shapes
     * turned out to be wrong the first time this code met the live API.
     */
    name: 'IdentifyOrg Live Contract (skips without a test key)',
    command: 'tsx scripts/test-identifyorg-live-contract.ts',
  },
  {
    name: 'Webhook Signature Verification',
    command: 'tsx scripts/test-webhook-signature.ts',
  },
  {
    name: 'Fee & Schema Invariants',
    command: 'tsx scripts/test-fee-and-schema-invariants.ts',
  },
  {
    name: 'User Username Management & Resolution',
    command: 'tsx scripts/test-username.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-username.json',
      EMAIL_PROVIDER: 'console',
      SUPPORT_UPLOAD_PROVIDER: 'mock',
      BRIDGE_MOCK_MODE: 'true',
    },
  },
  {
    name: 'Balance Transfer Ledger & Controls',
    command: 'tsx scripts/test-balance-transfer.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-balance-transfer.json',
      EMAIL_PROVIDER: 'console',
      SUPPORT_UPLOAD_PROVIDER: 'mock',
      ADMIN_API_KEY: 'balance-admin-key',
      BALANCE_TRANSFERS_ENABLED: 'false',
    },
  },
  {
    name: 'Deposit Confirmation & Webhook Processing',
    command: 'tsx scripts/test-deposit-confirmation.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-deposit-confirmation.json',
      EMAIL_PROVIDER: 'console',
      SUPPORT_UPLOAD_PROVIDER: 'mock',
      WALLET_PROVIDER: 'mock',
    },
  },
  {
    name: 'Wallet Controls & Isolation',
    command: 'tsx scripts/test-wallet-controls.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-wallet-controls.json',
      EMAIL_PROVIDER: 'console',
      APP_ENV: 'development',
    },
  },
  {
    name: 'User Preferences & Settings Policy',
    command: 'tsx scripts/test-user-preferences.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-preferences.json',
      EMAIL_PROVIDER: 'console',
      BRIDGE_MOCK_MODE: 'true',
    },
  },
  {
    name: 'System Incidents & Admin Health Tracking',
    command: 'tsx scripts/test-system-incidents.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-system-incidents.json',
      EMAIL_PROVIDER: 'console',
      SUPPORT_UPLOAD_PROVIDER: 'mock',
      BRIDGE_MOCK_MODE: 'true',
    },
  },
  {
    name: 'Legal Terms Acceptance & User Audit Verification',
    command: 'tsx scripts/test-legal-acceptance.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-legal.json',
      EMAIL_PROVIDER: 'console',
      BRIDGE_MOCK_MODE: 'true',
    },
  },
  {
    name: 'Multi-Chain Stellar Adapter & Protocols',
    command: 'tsx scripts/test-stellar-adapter.ts',
  },
  {
    name: 'Multi-Chain Solana SPL Transfers & RPC Failover',
    command: 'tsx scripts/test-solana-transfer.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-solana-transfer.json',
    },
  },
  {
    name: 'Multi-Chain Celo Adapter & Protocols',
    command: 'tsx scripts/test-celo-adapter.ts',
  },
  {
    name: 'Multi-Chain BNB Chain (BSC) Adapter & Protocols',
    command: 'tsx scripts/test-bsc-adapter.ts',
  },
  {
    name: 'Multi-Chain Arbitrum One Adapter & Protocols',
    command: 'tsx scripts/test-arbitrum-adapter.ts',
  },
  {
    name: 'Multi-Chain Arc Adapter & Native USDC Settlement',
    command: 'tsx scripts/test-arc-adapter.ts',
  },
  {
    name: 'Multi-Chain Starknet Adapter & felt252 Settlement',
    command: 'tsx scripts/test-starknet-adapter.ts',
  },
  {
    name: 'Paystack Config & DVA Type Guards',
    command: 'tsx scripts/test-paystack-config.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-paystack-config.json',
    },
  },
  {
    name: 'Paystack DVA Flow (local stub)',
    command: 'tsx scripts/test-paystack-dva-flow.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-paystack-dva.json',
    },
  },
  {
    name: 'Wallet Chain Family & Dashboard Balance KPI',
    command: 'tsx scripts/test-wallet-chain-family.ts',
    env: { DATABASE_PROVIDER: 'json', DATABASE_FILE: '.data/test-wallet-chain-family.json' },
  },
  {
    name: 'Starknet End to End (live RPC)',
    command: 'tsx scripts/test-starknet-e2e.ts',
    env: { DATABASE_PROVIDER: 'json', DATABASE_FILE: '.data/test-starknet-e2e.json' },
    liveOnly: true,
  },
  {
    name: 'Transfer Fee Policy',
    command: 'tsx scripts/test-transfer-fee-policy.ts',
    env: { DATABASE_PROVIDER: 'json', DATABASE_FILE: '.data/test-transfer-fee-policy.json' },
  },
  {
    name: 'Tiered Fees: Celo & Stellar',
    command: 'tsx scripts/test-tiered-fee-celo-stellar.ts',
    env: { DATABASE_PROVIDER: 'json', DATABASE_FILE: '.data/test-tiered-fee.json' },
  },
  {
    name: 'Service Agreement Fee Policy',
    command: 'tsx scripts/test-service-agreement-fee-policy.ts',
    env: { DATABASE_PROVIDER: 'json', DATABASE_FILE: '.data/test-sa-fee-policy.json' },
  },
  {
    name: 'MoneyGram Webhook Receiver & Routes',
    command: 'tsx scripts/test-moneygram-webhook.ts',
    env: { DATABASE_PROVIDER: 'json', DATABASE_FILE: '.data/test-moneygram-webhook.json' },
  },
  {
    name: 'MoneyGram Anchor Discovery & SEP-10 Trust',
    command: 'tsx scripts/test-moneygram-anchor.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-moneygram-anchor.json',
    },
  },
  {
    name: 'MoneyGram Stellar Preflight (live testnet)',
    command: 'tsx scripts/test-moneygram-stellar-preflight.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-moneygram-preflight.json',
    },
  },
  {
    name: 'MoneyGram USDC Cashout End to End (live testnet)',
    command: 'tsx scripts/test-moneygram-usdc-cashout.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-moneygram-usdc-cashout.json',
    },
  },
  {
    name: 'MoneyGram Transaction Status & Webhook Authentication',
    command: 'tsx scripts/test-moneygram-status-and-webhook.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-moneygram-status-webhook.json',
    },
  },
  {
    name: 'MoneyGram SEP-10 Auth, SEP-24 Init & Live Limits',
    command: 'tsx scripts/test-moneygram-sep24-limits.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-moneygram-sep24-limits.json',
    },
  },
  {
    name: 'MoneyGram Client Domain & Published stellar.toml',
    command: 'tsx scripts/test-moneygram-client-domain.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-moneygram-client-domain.json',
      MONEYGRAM_HOME_DOMAIN: 'www.sivantech.online',
      MONEYGRAM_STELLAR_PUBLIC_KEY: 'GC2U4MR5FDCOICAGDUQU5JAEOM4C4WQOCPB3NABMTYPLX56YCKC35N3V',
    },
  },
  {
    name: 'Paystack Routes & Webhooks Ingestion',
    command: 'tsx scripts/test-paystack-routes-and-webhooks.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-paystack-routes-webhooks.json',
    },
  },
  {
    name: 'Multi-Provider Daily Utility Engine (Airtime, Data, Electricity)',
    command: 'tsx scripts/test-paystack-utility-engine.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-paystack-utility-engine.json',
    },
  },
  {
    name: 'Multi-Chain Developer Gateway & Agent API',
    command: 'tsx scripts/test-developer-gateway.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-developer-gateway.json',
      EMAIL_PROVIDER: 'console',
      BRIDGE_MOCK_MODE: 'true',
      WALLET_PROVIDER: 'mock',
    },
  },
  {
    name: 'P2P Direct Transfer & Universal Target Resolver',
    command: 'tsx scripts/test-p2p-transfer.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-p2p-transfer.json',
      EMAIL_PROVIDER: 'console',
      BRIDGE_MOCK_MODE: 'true',
      ADMIN_API_KEY: 'test-admin-key',
    },
  },
  {
    name: 'Service Agreement Deadline Tracking',
    command: 'tsx scripts/test-service-agreements.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-service-agreements.json',
      EMAIL_PROVIDER: 'console',
      SUPPORT_UPLOAD_PROVIDER: 'mock',
      BRIDGE_MOCK_MODE: 'true',
      DEADLINE_SWEEP_SECONDS: '0',
    },
  },
  {
    name: 'Model Context Protocol (MCP) & A2A Gateway',
    command: 'tsx scripts/test-mcp-server.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-mcp-suite.json',
      EMAIL_PROVIDER: 'console',
      SUPPORT_UPLOAD_PROVIDER: 'mock',
      BRIDGE_MOCK_MODE: 'true',
      DEADLINE_SWEEP_SECONDS: '0',
    },
  },
  {
    name: 'Transaction PIN & Telegram Mini-App (TMA) Keypad',
    command: 'tsx scripts/test-transaction-pin-tma.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-tma-pin-suite.json',
      EMAIL_PROVIDER: 'console',
      SUPPORT_UPLOAD_PROVIDER: 'mock',
      BRIDGE_MOCK_MODE: 'true',
      DEADLINE_SWEEP_SECONDS: '0',
    },
  },
  {
    name: 'WebAuthn Passkeys & Biometric Security',
    command: 'tsx scripts/test-passkey-biometrics.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-passkey-suite.json',
      EMAIL_PROVIDER: 'console',
      SUPPORT_UPLOAD_PROVIDER: 'mock',
      BRIDGE_MOCK_MODE: 'true',
      DEADLINE_SWEEP_SECONDS: '0',
    },
  },
  {
    name: 'Machine Learning Fraud Engine & Risk Scoring',
    command: 'tsx scripts/test-fraud-engine-integration.ts',
    env: {
      DATABASE_PROVIDER: 'json',
      DATABASE_FILE: '.data/test-fraud-suite.json',
      EMAIL_PROVIDER: 'console',
      SUPPORT_UPLOAD_PROVIDER: 'mock',
      BRIDGE_MOCK_MODE: 'true',
      DEADLINE_SWEEP_SECONDS: '0',
    },
  },
];

function runMasterTestRunner() {
  console.log('\n==================================================');
  console.log('🚀 SIVAN PAYMENT - MASTER TEST SUITE RUNNER');
  console.log('==================================================\n');

  const startTime = Date.now();
  let passedCount = 0;
  let failedCount = 0;

  const runLive = String(process.env.RUN_LIVE_TESTNET_SUITES || '').toLowerCase() === 'true';
  for (const suite of TEST_SUITES) {
    if (suite.liveOnly && !runLive) {
      console.log(`⏭  SKIPPED (live-network suite, set RUN_LIVE_TESTNET_SUITES=true): ${suite.name}\n`);
      continue;
    }
    console.log(`▶ Running Suite: ${suite.name}...`);
    const envVars = {
      DATABASE_PROVIDER: 'json',
      EMAIL_PROVIDER: 'console',
      SUPPORT_UPLOAD_PROVIDER: 'mock',
      BRIDGE_MOCK_MODE: 'true',
      AUTH_DEV_SHOW_OTP: 'true',
      CUSTOMER_APP_URL: 'https://app.sivantech.online',
      USER_JWT_SECRET: process.env.USER_JWT_SECRET || 'ci-test-jwt-secret-local-only',
      ...process.env,
      ...(suite.env || {}),
    };

    const parts = suite.command.split(' ');
    const bin = parts[0] === 'node'
      ? process.execPath
      : parts[0] === 'tsx'
        ? path.join(process.cwd(), 'node_modules', '.bin', 'tsx')
        : parts[0];

    const result = spawnSync(bin, parts.slice(1), {
      cwd: process.cwd(),
      env: envVars,
      stdio: 'inherit',
    });

    if (result.status === 0) {
      passedCount++;
      console.log(`\n✅ PASSED: ${suite.name}\n`);
    } else {
      failedCount++;
      console.log(`\n❌ FAILED: ${suite.name} (Exit code: ${result.status})\n`);
    }
  }

  const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);

  console.log('==================================================');
  console.log('📊 MASTER TEST SUMMARY');
  console.log('==================================================');
  console.log(`Total Suites: ${TEST_SUITES.length}`);
  console.log(`Passed:       ${passedCount}`);
  console.log(`Failed:       ${failedCount}`);
  console.log(`Duration:     ${durationSec}s`);
  console.log('==================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runMasterTestRunner();
