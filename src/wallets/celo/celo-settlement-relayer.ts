import { createWalletClient, fallback, http, parseUnits, encodeFunctionData, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo, celoSepolia } from 'viem/chains';
import { CELO_USDC_MAINNET, CELO_USDC_SEPOLIA, CELO_CNGN_MAINNET, CELO_CUSD_MAINNET, celoRpcEndpoints, celoRpc } from './celo-rpc.js';
import { SIVAN_CELO_ATTRIBUTION_TAG, attachCeloAttributionTag, toDataSuffix } from './celo-tx-builder.js';
import { fetchNativeCeloBalance, resolveCeloFeeCurrencyOrNative } from './celo-fee-currency.js';
import { resolveNetworkMode } from '../network-mode.js';

const ERC20_ABI = parseAbi([
  'function transfer(address to, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
]);

export interface CeloSettlementParams {
  toAddress: string;
  amount: number | string;
  currency?: string;
  agreementId?: string;
  isRefund?: boolean;
}

export interface CeloSettlementResult {
  /**
   * true ONLY when the on-chain receipt has been obtained and status === '0x1'.
   * A broadcast that was accepted by the RPC node but whose receipt has not
   * yet been confirmed, or whose receipt shows status 0x0 (reverted), will
   * always produce success:false. Never trust this field without confirmed:true.
   */
  success: boolean;
  /**
   * true when a receipt with status 0x1 was obtained. false on revert, timeout,
   * or any other non-confirmation outcome. This field disambiguates
   * "broadcast sent" from "value actually moved on-chain".
   */
  confirmed?: boolean;
  txHash?: string;
  senderAddress?: string;
  error?: string;
}

/**
 * Returns the configured Celo Agent / Vault private key.
 * Loaded strictly from environment variables without hardcoded fallback keys.
 */
export function getCeloAgentPrivateKey(): `0x${string}` | null {
  const rawKey = (
    process.env.CELO_RELAY_AGENT_PRIVATE_KEY ||
    process.env.CELO_AGENT_PRIVATE_KEY ||
    process.env.CELO_RELAY_AGENT_PRIVATE_KEY ||
    process.env.SETTLEMENT_PRIVATE_KEY ||
    process.env.OPERATOR_PRIVATE_KEY ||
    process.env.TESTNET_PRIVATE_KEY_ ||
    ''
  ).trim();

  if (!rawKey) return null;
  const formatted = rawKey.startsWith('0x') ? rawKey : `0x${rawKey}`;
  if (/^0x[a-fA-F0-9]{64}$/.test(formatted)) {
    return formatted as `0x${string}`;
  }
  return null;
}

async function pollCeloTxConfirmation(
  txHash: string,
  senderAddress: string,
  production: boolean
): Promise<CeloSettlementResult> {
  const POLL_ATTEMPTS = 30;
  const POLL_INTERVAL_MS = 2_000;

  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }

    let receipt: any = null;
    try {
      receipt = await celoRpc<any>('eth_getTransactionReceipt', [txHash], { production });
    } catch {
      continue;
    }

    if (!receipt) continue;

    if (receipt.status === '0x1') {
      return {
        success: true,
        confirmed: true,
        txHash,
        senderAddress,
      };
    }

    if (receipt.status === '0x0') {
      console.error(
        `[CeloSettlementRelayer] Transaction ${txHash} was included but REVERTED (status 0x0). No funds were transferred.`
      );
      return {
        success: false,
        confirmed: false,
        txHash,
        error: `On-chain transaction reverted (status 0x0). No funds were transferred. txHash: ${txHash}`,
      };
    }

    console.warn(
      `[CeloSettlementRelayer] Unexpected receipt status "${receipt.status}" for ${txHash}; continuing to poll.`
    );
  }

  console.error(
    `[CeloSettlementRelayer] Receipt for ${txHash} did not arrive within ${POLL_ATTEMPTS * POLL_INTERVAL_MS / 1000}s. Status unknown.`
  );
  return {
    success: false,
    confirmed: false,
    txHash,
    error: `Transaction broadcast succeeded but on-chain confirmation timed out after ${POLL_ATTEMPTS * POLL_INTERVAL_MS / 1000}s. txHash: ${txHash} — verify manually on-chain before considering complete.`,
  };
}

export interface CeloGasSponsorResult {
  sponsored: boolean;
  paidIn: 'usdc' | 'usdt' | 'cusd' | 'celo';
  txHash?: string;
  relayerAddress?: string;
  sponsoredWei?: string;
  error?: string;
}

/**
 * Ensures a user's Celo EOA wallet has enough gas (either a CIP-64 stablecoin
 * feeCurrency token or native CELO) before broadcasting an ERC-20 transfer.
 * Uses the configured Sivan Relayer wallet (0x83ecb9...) with ERC-8021 tag.
 */
export async function ensureCeloGasSponsored(
  walletAddress: string,
  options?: { production?: boolean; gasLimit?: bigint }
): Promise<CeloGasSponsorResult> {
  const cleanTo = String(walletAddress || '').trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(cleanTo)) {
    throw new Error(`Invalid Celo wallet address for gas sponsorship: ${cleanTo}`);
  }

  const isMainnet = typeof options?.production === 'boolean'
    ? options.production
    : resolveNetworkMode() === 'mainnet';

  const feeRes = await resolveCeloFeeCurrencyOrNative(cleanTo, { production: isMainnet });
  if (feeRes.paidIn !== 'celo' && feeRes.feeCurrencyAddress) {
    // Wait: if resolveCeloFeeCurrencyOrNative defaulted to usdcAdapter only because balance was 0 everywhere,
    // verify whether a stablecoin fee balance actually exists by checking native balance + gas price below.
    const { getCeloFeeCurrencyRegistry } = await import('./celo-fee-currency.js');
    const reg = getCeloFeeCurrencyRegistry({ production: isMainnet });
    if (feeRes.feeCurrencyAddress !== reg.usdcAdapter) {
      return { sponsored: false, paidIn: feeRes.paidIn };
    }
    // Check if they genuinely hold USDC or defaulted to usdcAdapter with 0 balance
    const usdcBalHex = await celoRpc<string>('eth_call', [{
      to: reg.usdcToken,
      data: '0x70a08231' + cleanTo.slice(2).toLowerCase().padStart(64, '0'),
    }, 'latest'], { production: isMainnet }).catch(() => '0x0');
    if (usdcBalHex && BigInt(usdcBalHex) > 0n) {
      return { sponsored: false, paidIn: 'usdc' };
    }
  }

  // Compute live native CELO gas reservation matching PrivyWalletProvider.sendCeloTransfer
  const gasLimit = options?.gasLimit ?? 250_000n;
  const gasPriceHex = await celoRpc<string>('eth_gasPrice', [], { production: isMainnet }).catch(() => '0x2540be400'); // fallback 10 Gwei
  const baseGasPrice = BigInt(gasPriceHex || '0x2540be400');
  const maxFee = (baseGasPrice * 13n / 10n) + 2_000_000_000n;
  const computedReserve = (gasLimit * maxFee * 12n) / 10n;
  const minFloorWei = parseUnits('0.02', 18);
  const maxCapWei = parseUnits('0.15', 18);
  const targetReserveWei = computedReserve < minFloorWei
    ? minFloorWei
    : computedReserve > maxCapWei
      ? maxCapWei
      : computedReserve;

  const currentCeloWei = await fetchNativeCeloBalance(cleanTo, { production: isMainnet });
  if (currentCeloWei >= targetReserveWei) {
    return { sponsored: false, paidIn: 'celo' };
  }

  const privateKey = getCeloAgentPrivateKey();
  if (!privateKey) {
    throw new Error('Relayer private key is not configured for Celo gas sponsorship.');
  }

  const account = privateKeyToAccount(privateKey);
  const targetChain = isMainnet ? celo : celoSepolia;
  const endpoints = celoRpcEndpoints({ production: isMainnet }).filter((url) => !url.includes('alfajores'));
  const fallbackTransports = endpoints.length > 0
    ? endpoints.map((url) => http(url, { timeout: 15_000, retryCount: 2 }))
    : [http(isMainnet ? 'https://forno.celo.org' : 'https://forno.celo-sepolia.celo-testnet.org', { timeout: 15_000, retryCount: 2 })];

  const topUpWei = targetReserveWei - currentCeloWei;
  const relayerBalanceWei = await fetchNativeCeloBalance(account.address, { production: isMainnet });
  if (relayerBalanceWei < topUpWei + parseUnits('0.01', 18)) {
    throw new Error(`Relayer wallet ${account.address} has insufficient CELO to sponsor gas.`);
  }

  const client = createWalletClient({
    account,
    chain: targetChain,
    transport: fallback(fallbackTransports),
  });

  const attributionData = SIVAN_CELO_ATTRIBUTION_TAG
    ? (toDataSuffix(SIVAN_CELO_ATTRIBUTION_TAG) as `0x${string}`)
    : '0x';

  const txHash = await client.sendTransaction({
    to: cleanTo as `0x${string}`,
    value: topUpWei,
    data: attributionData,
  });

  const confirmed = await pollCeloTxConfirmation(txHash, account.address, isMainnet);
  if (!confirmed.success) {
    throw new Error(confirmed.error || `Gas sponsorship tx ${txHash} did not confirm.`);
  }

  return {
    sponsored: true,
    paidIn: 'celo',
    txHash,
    relayerAddress: account.address,
    sponsoredWei: topUpWei.toString(),
  };
}

/**
 * Automatically dispatches an on-chain ERC-20 transfer (e.g. USDC / cUSD) on Celo
 * from the Sivan Agent / Protocol Vault directly to the recipient's wallet address.
 * Includes official Sivan hackathon attribution tag.
 */
export async function dispatchCeloSettlementTransfer(
  params: CeloSettlementParams
): Promise<CeloSettlementResult> {
  const privateKey = getCeloAgentPrivateKey();
  if (!privateKey) {
    return {
      success: false,
      error: 'CELO_AGENT_PRIVATE_KEY is not configured in backend environment.',
    };
  }

  const cleanTo = String(params.toAddress || '').trim();
  if (!cleanTo.startsWith('0x') || cleanTo.length !== 42) {
    return {
      success: false,
      error: `Invalid Celo recipient address: ${cleanTo}`,
    };
  }

  const isMainnet = resolveNetworkMode() === 'mainnet';
  const targetChain = isMainnet ? celo : celoSepolia;
  const endpoints = celoRpcEndpoints({ production: isMainnet }).filter((url) => !url.includes('alfajores'));
  const fallbackTransports = endpoints.length > 0
    ? endpoints.map((url) => http(url, { timeout: 15_000, retryCount: 2 }))
    : [http(isMainnet ? 'https://forno.celo.org' : 'https://forno.celo-sepolia.celo-testnet.org', { timeout: 15_000, retryCount: 2 })];

  const curr = (params.currency || 'usdc').toUpperCase();
  let tokenAddress: `0x${string}`;
  let decimals = 6;

  if (curr === 'CNGN') {
    tokenAddress = CELO_CNGN_MAINNET as `0x${string}`;
    decimals = 6;
  } else if (curr === 'CUSD') {
    tokenAddress = (isMainnet ? CELO_CUSD_MAINNET : '0xEF4d55D6dE8e8d73232827Cd1e9b2F2dBb45bC80') as `0x${string}`;
    decimals = 18;
  } else {
    tokenAddress = (isMainnet ? CELO_USDC_MAINNET : CELO_USDC_SEPOLIA) as `0x${string}`;
    decimals = 6;
  }

  try {
    const account = privateKeyToAccount(privateKey);
    const client = createWalletClient({
      account,
      chain: targetChain,
      transport: fallback(fallbackTransports),
    });

    const amountRaw = parseUnits(String(params.amount), decimals);

    const baseCalldata = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'transfer',
      args: [cleanTo as `0x${string}`, amountRaw],
    });
    const finalData = attachCeloAttributionTag(baseCalldata, SIVAN_CELO_ATTRIBUTION_TAG) as `0x${string}`;

    const txHash = await client.sendTransaction({
      to: tokenAddress,
      data: finalData,
      value: 0n,
    });

    return await pollCeloTxConfirmation(txHash, account.address, isMainnet);
  } catch (err: any) {
    console.error('[CeloSettlementRelayer] On-chain transfer error:', err);
    return {
      success: false,
      error: err.message || 'On-chain transfer failed',
    };
  }
}
