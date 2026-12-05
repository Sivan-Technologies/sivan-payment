import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCip64SigningHash, buildCip64SignedRawTx, CELO_MAINNET_CHAIN_ID } from '../src/wallets/celo/cip64-serializer.js';
import { SIVAN_CELO_ATTRIBUTION_TAG, attachCeloAttributionTag, toDataSuffix, fromDataSuffix } from '../src/wallets/celo/celo-tx-builder.js';
import { encodeErc20Transfer } from '../src/wallets/provider/privy-wallet.provider.js';
import { CELO_CNGN_MAINNET, CELO_CNGN_DECIMALS } from '../src/wallets/celo/celo-rpc.js';
import { resolveNigerianBankCodeFromDirectory } from '../src/ngn/service/paystack-outbound-transfer.service.js';

test('CIP-64 serializer supports native CELO gas (empty feeCurrency) and cNGN transfer with ERC-8021 attribution', () => {
  const transferCalldata = encodeErc20Transfer('0x46eFfe0409BFE99b0435e7bb7219DC6586612345', '7000', CELO_CNGN_DECIMALS);
  const attributedData = attachCeloAttributionTag(transferCalldata, SIVAN_CELO_ATTRIBUTION_TAG);

  assert.deepEqual(fromDataSuffix(attributedData)?.codes, [SIVAN_CELO_ATTRIBUTION_TAG]);
  assert.ok(attributedData.endsWith('8021'));

  const signingHash = buildCip64SigningHash({
    chainId: CELO_MAINNET_CHAIN_ID,
    nonce: 0n,
    maxPriorityFeePerGas: 2_000_000_000n,
    maxFeePerGas: 260_000_000_000n,
    gasLimit: 250_000n,
    to: CELO_CNGN_MAINNET,
    value: 0n,
    data: attributedData,
    feeCurrency: '',
  });
  assert.match(signingHash, /^0x[0-9a-f]{64}$/);

  const fakePrivySig = '0x' + '11'.repeat(32) + '22'.repeat(32) + '1b';
  const rawTx = buildCip64SignedRawTx({
    chainId: CELO_MAINNET_CHAIN_ID,
    nonce: 0n,
    maxPriorityFeePerGas: 2_000_000_000n,
    maxFeePerGas: 260_000_000_000n,
    gasLimit: 250_000n,
    to: CELO_CNGN_MAINNET,
    value: 0n,
    data: attributedData,
    feeCurrency: '',
  }, fakePrivySig);

  assert.ok(rawTx.startsWith('0x7b'), 'CIP-64 type byte must be 0x7b');

  // Native CELO gas sponsor calldata carries pure ERC-8021 attribution suffix
  const sponsorData = toDataSuffix(SIVAN_CELO_ATTRIBUTION_TAG);
  assert.deepEqual(fromDataSuffix(sponsorData)?.codes, [SIVAN_CELO_ATTRIBUTION_TAG]);
});

test('resolveNigerianBankCodeFromDirectory maps legacy Breet OPay - Paycom to 999992 without defaulting unknown banks to 058', async () => {
  const opayCode = await resolveNigerianBankCodeFromDirectory({
    bankCode: '',
    bankName: 'OPay - Paycom',
    provider: 'breet',
    bankId: '25',
  });
  assert.equal(opayCode, '999992');

  const kudaCode = await resolveNigerianBankCodeFromDirectory({
    bankCode: '',
    bankName: 'Kuda Microfinance Bank',
    provider: 'breet',
    bankId: '23',
  });
  assert.equal(kudaCode, '50211');

  const unknownCode = await resolveNigerianBankCodeFromDirectory({
    bankCode: '',
    bankName: 'Completely Unknown Fictional Microbank',
  });
  assert.equal(unknownCode, '');
});
