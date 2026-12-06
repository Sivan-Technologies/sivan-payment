import test from 'node:test';
import assert from 'node:assert/strict';
import { getWalletProvider } from '../src/wallets/provider/provider-registry.js';
import { PrivyWalletProvider } from '../src/wallets/provider/privy-wallet.provider.js';
import { scanForDeposits } from '../src/deposits/deposit-detection.service.js';
import { db } from '../src/database/json-database.js';

test('getWalletProvider resolves evm_native and stellar_native to PrivyWalletProvider', () => {
  const evmProvider = getWalletProvider('evm_native');
  const stellarProvider = getWalletProvider('stellar_native');

  assert.ok(evmProvider instanceof PrivyWalletProvider);
  assert.ok(stellarProvider instanceof PrivyWalletProvider);
  assert.equal(evmProvider.name, 'privy');
});

test('getWalletProvider still rejects truly unsupported providers', () => {
  assert.throws(
    () => getWalletProvider('unsupported_vendor_xyz'),
    /Unsupported wallet provider: unsupported_vendor_xyz/
  );
});

test('PrivyWalletProvider.createTransfer returns pending_user_signature for external evm_native wallets', async () => {
  const provider = getWalletProvider('evm_native');
  const res = await provider.createTransfer({
    userId: 'usr_test_external',
    providerWalletId: 'evm_0x000000000000000000000000000000000000dEaD',
    asset: 'usdt',
    chain: 'celo',
    amount: '5.00',
    toAddress: '0x1111111111111111111111111111111111111111',
    idempotencyKey: 'test-evm-native-transfer',
    networkMode: 'mainnet',
  });

  assert.equal(res.status, 'pending_user_signature');
  assert.match(String(res.userSignaturePayload?.reason ?? ''), /External self-custody wallet/i);
});

test('scanForDeposits handles evm_native and survives an unknown provider row without crashing', async (t) => {
  t.mock.method(db, 'listWalletControls', async () => []);
  t.mock.method(db, 'listAllOpenWallets', async () => [
    {
      id: 'uw_bad_provider',
      userId: 'usr_bad',
      provider: 'legacy_broken_provider' as any,
      providerWalletId: 'bad_1',
      chain: 'celo',
      address: '0x0000000000000000000000000000000000000001',
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'uw_evm_native',
      userId: 'usr_evm',
      provider: 'evm_native',
      providerWalletId: 'evm_0x0000000000000000000000000000000000000002',
      chain: 'celo',
      address: '0x0000000000000000000000000000000000000002',
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ]);
  t.mock.method(PrivyWalletProvider.prototype, 'getBalances', async () => []);

  const outcome = await scanForDeposits();
  assert.ok(outcome.unreadable >= 1);
  assert.ok(outcome.walletsScanned >= 1);
});
