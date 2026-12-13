import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { StarknetSubmissionJournal } from '../src/submission-journal.js';

globalThis.fetch = async () => { throw new Error('Network disabled'); };
const db = new PGlite();
await db.exec(readFileSync(new URL('./schema/092.sql',import.meta.url),'utf8'));
await db.exec(readFileSync(new URL('./schema/093.sql',import.meta.url),'utf8'));
const journal = new StarknetSubmissionJournal(db);
const intent = {id:'fixture-1',intentDigest:'digest',chainId:'SN_SEPOLIA' as const,sender:'0x123',messageHash:'0x456',nonce:'0x1',executeBefore:'2000000000'};
let calls=0;
const submit = async () => { calls++; return {transaction_hash:'0xabc',tracking_id:'fixture'}; };
const outcomes = await Promise.allSettled([journal.dispatch(intent,submit),journal.dispatch(intent,submit)]);
assert.equal(calls,1);
assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
assert.equal((await journal.get(intent.id)).status,'submitted');
// New process/store instance cannot dispatch an existing attempt again.
await assert.rejects(new StarknetSubmissionJournal(db).dispatch(intent,submit));
assert.equal(calls,1);
await assert.rejects(journal.dispatch({...intent,intentDigest:'tampered'},submit));
await assert.rejects(journal.dispatch({...intent,id:'nonce-reuse'},submit));
assert.equal(calls,1);
await assert.rejects(journal.dispatch({...intent,id:'lost-response',nonce:'0x2'},async()=>{calls++;throw new Error('timeout after acceptance');}));
assert.equal((await journal.get('lost-response')).status,'unknown');
await assert.rejects(journal.dispatch({...intent,id:'lost-response',nonce:'0x2'},submit));
assert.equal(calls,2);
await assert.rejects(journal.dispatch({...intent,id:'missing-hash',nonce:'0x3'},async()=>({tracking_id:'track-only'})));
assert.equal((await journal.get('missing-hash')).tracking_id,'track-only');
assert.equal((await journal.get('missing-hash')).status,'unknown');
// Crash after durable claim but before response persistence: no lease expiry retry.
await db.query(`INSERT INTO payments_starknet_submissions
 (id,intent_digest,chain_id,sender,message_hash,execution_nonce,execute_before,status)
 VALUES ('crashed','digest','SN_SEPOLIA','291','0x456','4',2000000000,'dispatching')`);
await assert.rejects(new StarknetSubmissionJournal(db).dispatch({...intent,id:'crashed',nonce:'0x4'},submit));
assert.equal(calls,2);
// Response persistence outage must never re-execute; claim survives.
const failing = new StarknetSubmissionJournal({query: async(sql,values)=> {
  if(sql.includes('UPDATE')) throw new Error('storage unavailable');
  return db.query(sql,values);
}});
await assert.rejects(failing.dispatch({...intent,id:'persist-failed',nonce:'0x5'},submit));
assert.equal((await journal.get('persist-failed')).status,'dispatching');
await assert.rejects(journal.dispatch({...intent,id:'persist-failed',nonce:'0x5'},submit));
assert.equal(calls,3);
await db.close();
console.log('Starknet journal isolated SQL scenarios passed: concurrency, replay, intent/nonce conflict, timeout, missing hash, restart and persistence failure.');
