import { createPublicClient, createWalletClient, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo } from 'viem/chains';

export type CngnRefundStatus = 'NONE' | 'LOCKED' | 'REFUNDED' | 'PENDING_TOPUP' | 'FAILED';

export interface ExactCngnRefundParams {
  intentId: string;
  senderWallet: string;
  receivedCngnRaw: string;
}

export interface ExactCngnRefundResult {
  outcome: 'REFUNDED' | 'PENDING_TOPUP' | 'FAILED';
  txHash?: string;
  amountRaw: string;
  error?: string;
}

const CELO_CNGN_CONTRACT = '0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f' as const;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

const ERC20_ABI = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
  'function transfer(address to, uint256 value) returns (bool)',
]);

function resolveTreasuryPrivateKey(): `0x${string}` | null {
  const raw = (
    process.env.CELO_CNGN_TREASURY_PRIVATE_KEY ||
    process.env.CELO_AGENT_PRIVATE_KEY ||
    ''
  ).trim();
  if (!raw) return null;
  const normalized = raw.startsWith('0x') ? raw : `0x${raw}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(normalized)) return null;
  return normalized as `0x${string}`;
}

export async function executeExactCngnOnChainRefund(
  params: ExactCngnRefundParams
): Promise<ExactCngnRefundResult> {
  const sender = String(params.senderWallet || '').trim();
  const amountRawStr = String(params.receivedCngnRaw || '0').trim();

  if (!/^0x[0-9a-fA-F]{40}$/.test(sender) || sender.toLowerCase() === ZERO_ADDRESS) {
    return {
      outcome: 'FAILED',
      amountRaw: amountRawStr,
      error: 'Invalid or missing verified on-chain senderWallet for cNGN refund.',
    };
  }

  let amountRaw: bigint;
  try {
    amountRaw = BigInt(amountRawStr);
  } catch {
    return {
      outcome: 'FAILED',
      amountRaw: amountRawStr,
      error: 'Invalid receivedCngnRaw value.',
    };
  }
  if (amountRaw <= 0n) {
    return {
      outcome: 'FAILED',
      amountRaw: amountRawStr,
      error: 'receivedCngnRaw must be greater than zero.',
    };
  }

  const pk = resolveTreasuryPrivateKey();
  if (!pk) {
    return {
      outcome: 'FAILED',
      amountRaw: amountRawStr,
      error: 'Treasury Celo signer key is not configured.',
    };
  }

  const rpcUrl = (process.env.CELO_RPC_URL || 'https://forno.celo.org').trim();
  const account = privateKeyToAccount(pk);
  const publicClient = createPublicClient({ chain: celo, transport: http(rpcUrl) });
  const walletClient = createWalletClient({ account, chain: celo, transport: http(rpcUrl) });

  try {
    const [cngnBalance, celoBalance] = await Promise.all([
      publicClient.readContract({
        address: CELO_CNGN_CONTRACT,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [account.address],
      }),
      publicClient.getBalance({ address: account.address }),
    ]);

    // Never send a partial refund — require exact full amount in Treasury
    if (cngnBalance < amountRaw) {
      return {
        outcome: 'PENDING_TOPUP',
        amountRaw: amountRawStr,
        error: `Insufficient Treasury cNGN balance (${cngnBalance.toString()} < ${amountRaw.toString()}). Partial refunds are blocked.`,
      };
    }
    if (celoBalance <= 0n) {
      return {
        outcome: 'PENDING_TOPUP',
        amountRaw: amountRawStr,
        error: 'Insufficient CELO gas balance in Treasury wallet for refund.',
      };
    }

    const txHash = await walletClient.writeContract({
      address: CELO_CNGN_CONTRACT,
      abi: ERC20_ABI,
      functionName: 'transfer',
      args: [sender as `0x${string}`, amountRaw],
    });

    const receipt = await publicClient.waitForTransactionReceipt({
      hash: txHash,
      confirmations: 1,
      timeout: 60_000,
    });

    if (receipt.status !== 'success') {
      return {
        outcome: 'FAILED',
        txHash,
        amountRaw: amountRawStr,
        error: 'Celo refund transaction reverted on-chain.',
      };
    }

    return {
      outcome: 'REFUNDED',
      txHash,
      amountRaw: amountRawStr,
    };
  } catch (err: any) {
    return {
      outcome: 'FAILED',
      amountRaw: amountRawStr,
      error: err?.shortMessage || err?.message || 'On-chain cNGN refund broadcast failed.',
    };
  }
}
