import { createHash } from 'node:crypto';
import { StarknetSubmissionUnknown } from './transfer-safety.js';

export interface JournalSql {
  query(sql: string, values?: any[]): Promise<{ rows: any[] }>;
}
export interface SubmissionIntent {
  id: string;
  intentDigest: string;
  chainId: 'SN_MAIN' | 'SN_SEPOLIA';
  sender: string;
  messageHash: string;
  nonce: string;
  executeBefore: string;
  paymasterEndpointDigest?: string;
}
export function submissionDigest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/** Permanent dispatch fence, not an expiring lease. Uncertainty never authorizes retry. */
export class StarknetSubmissionJournal {
  constructor(private readonly sql: JournalSql) {}

  async get(id: string) {
    return (await this.sql.query('SELECT * FROM payments_starknet_submissions WHERE id=$1',[id])).rows[0];
  }

  async dispatch<T extends { transaction_hash?: string; tracking_id?: string }>(
    intent: SubmissionIntent, submit: () => Promise<T>,
  ): Promise<T> {
    if (!intent.id || !intent.intentDigest) throw new Error('Starknet durable intent required');
    // Any ambiguous DB response is also fenced conservatively: insertion could
    // have committed. Never release an existing attempt's funds on conflict.
    let claimed;
    try {
      claimed = await this.sql.query(`INSERT INTO payments_starknet_submissions
        (id,intent_digest,chain_id,sender,message_hash,execution_nonce,execute_before,status,paymaster_endpoint_digest)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'dispatching',$8)
        ON CONFLICT DO NOTHING RETURNING id`,[
        intent.id,intent.intentDigest,intent.chainId,BigInt(intent.sender).toString(),
        intent.messageHash,BigInt(intent.nonce).toString(),intent.executeBefore,intent.paymasterEndpointDigest ?? null,
      ]);
    } catch { throw new StarknetSubmissionUnknown(); }
    if (claimed.rows.length !== 1) throw new StarknetSubmissionUnknown();
    try {
      const result = await submit();
      const validHash = typeof result.transaction_hash === 'string' && /^0x[0-9a-f]{1,64}$/i.test(result.transaction_hash) && BigInt(result.transaction_hash) > 0n;
      await this.sql.query(`UPDATE payments_starknet_submissions SET status=$2,
        transaction_hash=$3,tracking_id=$4,updated_at=now() WHERE id=$1 AND status='dispatching'`,
      [intent.id,validHash ? 'submitted' : 'unknown',validHash ? result.transaction_hash : null,result.tracking_id ?? null]);
      if (!validHash) throw new StarknetSubmissionUnknown();
      return result;
    } catch {
      await this.sql.query(`UPDATE payments_starknet_submissions SET status='unknown',updated_at=now()
        WHERE id=$1 AND status='dispatching'`,[intent.id]).catch(() => undefined);
      throw new StarknetSubmissionUnknown();
    }
  }
}
