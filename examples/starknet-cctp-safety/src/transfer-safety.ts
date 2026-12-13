import { hash, shortString } from 'starknet';
export interface StarknetCall { contract_address: string; entry_point_selector: string; calldata: string[]; }

export class StarknetSubmissionUnknown extends Error {
  readonly code = 'STARKNET_SUBMISSION_UNKNOWN';
  constructor() { super('Starknet submission outcome is unknown; reconcile before retrying.'); }
}
export function isStarknetSubmissionUnknown(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'STARKNET_SUBMISSION_UNKNOWN';
}
const felt = (v: unknown): bigint => {
  if (typeof v !== 'string' || !/^(0x[0-9a-f]+|[0-9]+)$/i.test(v)) throw new Error('Invalid Starknet felt');
  const n = BigInt(v);
  if (n < 0n || n >= 2n ** 251n + 17n * 2n ** 192n + 1n) throw new Error('Felt out of range');
  return n;
};

/**
 * A SAVED, USER-AUTHENTICATED approval for the ONE extra call a paymaster
 * may append: the gas-fee transfer. This is the "fee review" the readiness
 * audit requires before extra gas calls can pass validation. It is created
 * under the same authorization gate as the payment itself (for CCTP burns:
 * inside the PIN-gated quote acceptance), carries an expiry, and pins the
 * gas token, the fee recipient and a hard cap in base units. Anything the
 * paymaster appends that differs in ANY of those fails closed.
 */
export interface StarknetGasFeeReview {
  userId: string;
  chainId: 'SN_MAIN' | 'SN_SEPOLIA';
  /** ERC-20 the gas is paid in (USDC on this rail). */
  gasToken: string;
  /** The paymaster's fee receiver, pinned ahead of time. A rotated
   *  receiver fails validation until ops re-approves the new one. */
  feeRecipient: string;
  /** Hard cap, base units of gasToken. The appended call may charge less,
   *  never more. */
  maxAmountBaseUnits: string;
  /** Unix seconds. An expired review authorizes nothing. */
  expiresAtEpochS: number;
}

const TRANSFER_SELECTOR = hash.getSelectorFromName('transfer');

/** The appended fee call against the saved review. Throws with the exact
 *  mismatch; never partial-passes. */
export function assertApprovedGasFeeCall(
  actual: { To?: unknown; Selector?: unknown; Calldata?: unknown },
  review: StarknetGasFeeReview,
  production: boolean,
  now: number
): void {
  const chain = production ? 'SN_MAIN' : 'SN_SEPOLIA';
  if (review.chainId !== chain) throw new Error('Gas fee approval is for a different network');
  if (!Number.isFinite(review.expiresAtEpochS) || now >= review.expiresAtEpochS) throw new Error('Gas fee approval has expired');
  const selector = typeof actual.Selector === 'string' && !/^(0x[0-9a-f]+|[0-9]+)$/i.test(actual.Selector)
    ? hash.getSelectorFromName(actual.Selector) : actual.Selector;
  if (felt(selector as string) !== felt(TRANSFER_SELECTOR)) throw new Error('Paymaster fee call is not an ERC-20 transfer');
  if (felt(actual.To as string) !== felt(review.gasToken)) throw new Error('Paymaster fee token differs from the approved gas token');
  const calldata = actual.Calldata;
  if (!Array.isArray(calldata) || calldata.length !== 3) throw new Error('Paymaster fee call has an unexpected calldata shape');
  if (felt(calldata[0]) !== felt(review.feeRecipient)) throw new Error('Paymaster fee recipient differs from the approved recipient');
  const amount = felt(calldata[1]) + (felt(calldata[2]) << 128n);
  const cap = BigInt(review.maxAmountBaseUnits);
  if (!(cap > 0n)) throw new Error('Gas fee approval has no positive cap');
  if (amount <= 0n) throw new Error('Paymaster fee amount is not positive');
  if (amount > cap) throw new Error(`Paymaster fee ${amount} exceeds the approved cap ${cap}`);
}

/** Strict SNIP-9 v2 schema. Unknown formats fail closed. An extra paymaster
 *  gas-fee call passes ONLY when a saved, unexpired StarknetGasFeeReview
 *  approves its exact token, recipient and amount cap. */
export function validateStarknetSigningPayload(data: any, calls: StarknetCall[], production: boolean, now = Math.floor(Date.now()/1000), approvedGasFee?: StarknetGasFeeReview): void {
  const expectedTypes = {
    StarknetDomain: [{name:'name',type:'shortstring'},{name:'version',type:'shortstring'},{name:'chainId',type:'shortstring'},{name:'revision',type:'shortstring'}],
    OutsideExecution: [{name:'Caller',type:'ContractAddress'},{name:'Nonce',type:'felt'},{name:'Execute After',type:'u128'},{name:'Execute Before',type:'u128'},{name:'Calls',type:'Call*'}],
    Call: [{name:'To',type:'ContractAddress'},{name:'Selector',type:'selector'},{name:'Calldata',type:'felt*'}],
  };
  if (!data || data.primaryType !== 'OutsideExecution' || Object.keys(data.types ?? {}).length !== 3 ||
      Object.entries(expectedTypes).some(([k,v]) => JSON.stringify(data.types[k]) !== JSON.stringify(v))) {
    throw new Error('Unapproved Starknet typed-data schema');
  }
  const domain = data.domain;
  if (Object.keys(domain ?? {}).sort().join('|') !== 'chainId|name|revision|version' || domain?.name !== 'Account.execute_from_outside' || String(domain.version) !== '2' || String(domain.revision) !== '1') throw new Error('Unapproved Starknet domain');
  const chain = production ? 'SN_MAIN' : 'SN_SEPOLIA';
  if (domain.chainId !== chain && felt(domain.chainId) !== felt(shortString.encodeShortString(chain))) throw new Error('Starknet signing chain mismatch');
  const m = data.message;
  if (!m || Object.keys(m).sort().join('|') !== Object.keys({Caller:0,Nonce:0,'Execute After':0,'Execute Before':0,Calls:0}).sort().join('|')) throw new Error('Unexpected signing fields');
  felt(m.Caller); felt(m.Nonce);
  const after = felt(String(m['Execute After'])), before = felt(String(m['Execute Before']));
  if (after > BigInt(now) || before <= BigInt(now) || before > BigInt(now + 300)) throw new Error('Invalid Starknet signing window');
  if (!Array.isArray(m.Calls)) throw new Error('Unapproved calls or paymaster fee');
  const matchesAuthorized = (actual: any, c: StarknetCall): boolean => {
    if (!actual || Object.keys(actual).sort().join('|') !== 'Calldata|Selector|To') throw new Error('Invalid call shape');
    const selector = typeof actual.Selector === 'string' && !/^(0x[0-9a-f]+|[0-9]+)$/i.test(actual.Selector)
      ? hash.getSelectorFromName(actual.Selector) : actual.Selector;
    return felt(actual.To) === felt(c.contract_address) && felt(selector) === felt(c.entry_point_selector) &&
      Array.isArray(actual.Calldata) && actual.Calldata.length === c.calldata.length &&
      !actual.Calldata.some((v: unknown, j: number) => felt(v) !== felt(c.calldata[j]));
  };
  if (m.Calls.length === calls.length) {
    // Exact shape: every signed call IS an authorized call, in order.
    calls.forEach((c, i) => {
      if (!matchesAuthorized(m.Calls[i], c)) throw new Error('Starknet signed call differs from authorized call');
    });
    return;
  }
  /**
   * EXACTLY one extra call, and only with a saved review. The authorized
   * calls must still appear complete and in order; the single leftover is
   * validated as the approved gas fee wherever the paymaster placed it.
   * Two extras, a missing authorized call, or no review: fail closed.
   */
  if (!approvedGasFee || m.Calls.length !== calls.length + 1) throw new Error('Unapproved calls or paymaster fee');
  let extraIndex = -1;
  let authorizedIndex = 0;
  for (let i = 0; i < m.Calls.length; i += 1) {
    if (authorizedIndex < calls.length && matchesAuthorized(m.Calls[i], calls[authorizedIndex])) {
      authorizedIndex += 1;
    } else if (extraIndex === -1) {
      extraIndex = i;
    } else {
      throw new Error('Unapproved calls or paymaster fee');
    }
  }
  if (authorizedIndex !== calls.length || extraIndex === -1) throw new Error('Unapproved calls or paymaster fee');
  assertApprovedGasFeeCall(m.Calls[extraIndex], approvedGasFee, production, now);
}

export function starknetReceiptOutcome(receipt: any, expectedHash: string): 'confirmed' | 'failed' | 'unknown' {
  try {
    if (!receipt || felt(receipt.transaction_hash) !== felt(expectedHash) ||
        !['ACCEPTED_ON_L1','ACCEPTED_ON_L2'].includes(receipt.finality_status)) return 'unknown';
    if (receipt.execution_status === 'SUCCEEDED') return 'confirmed';
    if (receipt.execution_status === 'REVERTED') return 'failed';
  } catch { /* missing/malformed evidence stays unknown */ }
  return 'unknown';
}
