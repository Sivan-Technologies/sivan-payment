import assert from 'node:assert/strict';
import { submitRecordedStellarMint } from '../src/recorded-submission.js';
const hash = 'a'.repeat(64);
const events: string[] = [];
assert.deepEqual(await submitRecordedStellarMint(hash, async () => { events.push('saved'); }, async () => {
  events.push('submitted'); return {hash, status:'PENDING'};
}), {txHash:hash});
assert.deepEqual(events, ['saved', 'submitted']);
let submissions = 0;
const submit = async () => { submissions++; return {hash,status:'PENDING'}; };
await assert.rejects(submitRecordedStellarMint(hash, undefined, submit));
await assert.rejects(submitRecordedStellarMint('bad', async () => {}, submit));
await assert.rejects(submitRecordedStellarMint(hash, async () => { throw new Error('fixture persistence failure'); }, submit));
assert.equal(submissions, 0);
await assert.rejects(submitRecordedStellarMint(hash, async () => {}, async () => ({hash:'b'.repeat(64),status:'PENDING'})));
await assert.rejects(submitRecordedStellarMint(hash, async () => {}, async () => ({hash,status:'ERROR'})));
await assert.rejects(submitRecordedStellarMint(hash, async () => {}, async () => { throw new Error('fixture ambiguous response'); }));
await assert.rejects(fetch('https://example.invalid'));
console.log('Recorded-submission ordering/failure checks and network guard passed. No chain submission.');
