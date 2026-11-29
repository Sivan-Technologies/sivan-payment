import assert from 'node:assert/strict';
import pg from 'pg';

const { Pool } = pg;

/**
 * Real PostgreSQL 16 50-Concurrency Double-Spend & Overdraft Stress Proof.
 * Runs ONLY against an isolated CI/test Postgres instance (TEST_POSTGRES_URL).
 * Never connects to production or staging databases.
 */
async function run() {
  const url = (process.env.TEST_POSTGRES_URL || '').trim();
  if (!url) {
    console.log('SKIP_PG_CONCURRENCY_TEST: TEST_POSTGRES_URL not set.');
    return;
  }

  const pool = new Pool({ connectionString: url, max: 30 });
  try {
    // ── Proof A: cngn_treasury_payout_intents UNIQUE (LOWER(celo_tx_hash), celo_log_index) ──
    await pool.query(`
      DROP TABLE IF EXISTS cngn_pg_stress_intents;
      CREATE TABLE cngn_pg_stress_intents (
        id TEXT PRIMARY KEY,
        celo_tx_hash TEXT,
        celo_log_index INTEGER,
        status TEXT NOT NULL DEFAULT 'AWAITING_CNGN'
      );
      CREATE UNIQUE INDEX idx_cngn_pg_stress_tx_unique
        ON cngn_pg_stress_intents (LOWER(celo_tx_hash), celo_log_index)
        WHERE celo_tx_hash IS NOT NULL;
    `);

    const intentIds: string[] = [];
    for (let i = 0; i < 50; i++) {
      const id = `stress_intent_${i}`;
      intentIds.push(id);
      await pool.query('INSERT INTO cngn_pg_stress_intents (id) VALUES ($1)', [id]);
    }

    const sharedTxHash = `0x${'dd'.repeat(32)}`;
    const lockAttempts = await Promise.allSettled(
      intentIds.map(async (id) => {
        const res = await pool.query(
          `UPDATE cngn_pg_stress_intents
           SET celo_tx_hash = $1, celo_log_index = 0, status = 'PAYOUT_DISPATCHING'
           WHERE id = $2 AND status = 'AWAITING_CNGN'
           RETURNING id`,
          [sharedTxHash, id]
        );
        if (res.rowCount !== 1) throw new Error('NOT_UPDATED');
        return id;
      })
    );

    const winnersA = lockAttempts.filter((r) => r.status === 'fulfilled');
    const losersA = lockAttempts.filter((r) => r.status === 'rejected');
    assert.equal(winnersA.length, 1, `Expected 1 Postgres UNIQUE lock winner, got ${winnersA.length}`);
    assert.equal(losersA.length, 49, `Expected 49 Postgres 23505 rejections, got ${losersA.length}`);
    for (const rej of losersA) {
      const code = ((rej as PromiseRejectedResult).reason as any)?.code;
      assert.equal(code, '23505', `Expected Postgres unique_violation 23505, got ${code}`);
    }

    // ── Proof B: Double-Entry SELECT ... FOR UPDATE + CHECK (available_kobo >= 0) ──
    await pool.query(`
      DROP TABLE IF EXISTS stress_ledger_accounts;
      CREATE TABLE stress_ledger_accounts (
        account_id TEXT PRIMARY KEY,
        available_kobo BIGINT NOT NULL CHECK (available_kobo >= 0)
      );
      INSERT INTO stress_ledger_accounts (account_id, available_kobo)
      VALUES ('user_ngn_stress', 1000000); -- 10,000.00 NGN
    `);

    // Fire 50 simultaneous 5,000 NGN (500,000 kobo) debits -> ONLY 2 may succeed, final balance MUST be 0
    const debitAttempts = await Promise.allSettled(
      Array.from({ length: 50 }, async () => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const row = await client.query(
            'SELECT available_kobo FROM stress_ledger_accounts WHERE account_id = $1 FOR UPDATE',
            ['user_ngn_stress']
          );
          const avail = BigInt(row.rows[0].available_kobo);
          if (avail < 500000n) {
            await client.query('ROLLBACK');
            throw new Error('INSUFFICIENT_FUNDS');
          }
          await client.query(
            'UPDATE stress_ledger_accounts SET available_kobo = available_kobo - 500000 WHERE account_id = $1',
            ['user_ngn_stress']
          );
          await client.query('COMMIT');
          return 'DEBITED';
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      })
    );

    const winnersB = debitAttempts.filter((r) => r.status === 'fulfilled');
    const losersB = debitAttempts.filter((r) => r.status === 'rejected');
    const finalBal = await pool.query(
      'SELECT available_kobo FROM stress_ledger_accounts WHERE account_id = $1',
      ['user_ngn_stress']
    );

    assert.equal(winnersB.length, 2, `Expected exactly 2 debits of 5,000 NGN from 10,000 NGN, got ${winnersB.length}`);
    assert.equal(losersB.length, 48, `Expected 48 insufficient-funds rejections, got ${losersB.length}`);
    assert.equal(String(finalBal.rows[0].available_kobo), '0', 'Final balance must be exactly 0 kobo (zero overdraft)');

    console.log('ALL_LIVE_POSTGRES16_50_CONCURRENCY_PROOFS_PASSED');
  } finally {
    await pool.end();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
