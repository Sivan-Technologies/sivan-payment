/** The Stellar hash is known before broadcast. Failure to store it forbids
 * submission; an ambiguous response cannot erase the durable lookup key. */
export async function submitRecordedStellarMint(
  hash: string,
  record: ((hash: string) => Promise<void>) | undefined,
  submit: () => Promise<{hash: string; status: string}>,
): Promise<{txHash:string}> {
  if(!/^[\da-f]{64}$/i.test(hash) || !record) throw new Error('Durable Stellar transaction recorder and hash are required');
  await record(hash);
  const result=await submit();
  if(result.hash!==hash) throw new Error('Stellar returned an unexpected transaction hash');
  if(result.status==='ERROR') throw new Error('Stellar rejected the mint submission; reconcile the recorded hash');
  return {txHash:hash};
}
