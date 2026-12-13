import assert from 'node:assert/strict';
import { hash } from 'starknet';
import { validateStarknetSigningPayload, starknetReceiptOutcome, StarknetSubmissionUnknown, isStarknetSubmissionUnknown } from '../src/transfer-safety.js';

// Pure fixtures only: no env loading, database, accounts, signing or network.
globalThis.fetch = async () => { throw new Error('Network forbidden in isolated test'); };
const calls = [{ contract_address: '0x123', entry_point_selector: hash.getSelectorFromName('transfer'), calldata: ['0x456', '1000000', '0'] }];
const fixture = () => ({
  types: {
    StarknetDomain: [{name:'name',type:'shortstring'},{name:'version',type:'shortstring'},{name:'chainId',type:'shortstring'},{name:'revision',type:'shortstring'}],
    OutsideExecution: [{name:'Caller',type:'ContractAddress'},{name:'Nonce',type:'felt'},{name:'Execute After',type:'u128'},{name:'Execute Before',type:'u128'},{name:'Calls',type:'Call*'}],
    Call: [{name:'To',type:'ContractAddress'},{name:'Selector',type:'selector'},{name:'Calldata',type:'felt*'}],
  },
  primaryType: 'OutsideExecution',
  domain: { name:'Account.execute_from_outside', version:'2', revision:'1', chainId:'SN_MAIN' },
  message: { Caller:'0x1', Nonce:'0x2', 'Execute After':'900', 'Execute Before':'1100', Calls:[{To:'0x123', Selector:'transfer', Calldata:['0x456','1000000','0']}] },
});
let checks = 0;
const check = (fn: () => void) => { fn(); checks++; };
check(() => validateStarknetSigningPayload(fixture(), calls, true, 1000));
for (const mutate of [
  (d:any) => { d.domain.chainId='SN_SEPOLIA'; },
  (d:any) => { d.domain.name='malicious'; },
  (d:any) => { d.domain.extra='unexpected'; },
  (d:any) => { d.primaryType='Other'; },
  (d:any) => { d.types.Call[0].type='felt'; },
  (d:any) => { d.message.Calls[0].To='0x999'; },
  (d:any) => { d.message.Calls[0].Calldata[0]='0x999'; },
  (d:any) => { d.message.Calls[0].Calldata[1]='2000000'; },
  (d:any) => { d.message.Calls[0].Selector='approve'; },
  (d:any) => { d.message.Calls.push(d.message.Calls[0]); },
  (d:any) => { d.message.Calls=[]; },
  (d:any) => { d.message['Execute Before']='1000'; },
  (d:any) => { d.message['Execute Before']='1301'; },
  (d:any) => { d.message['Execute After']='1001'; },
  (d:any) => { d.message.Nonce='-1'; },
  (d:any) => { d.message.extra='unexpected'; },
]) check(() => { const d=fixture(); mutate(d); assert.throws(() => validateStarknetSigningPayload(d,calls,true,1000)); });
for (const finality of ['RECEIVED','PRE_CONFIRMED','ACCEPTED_ON_L2','ACCEPTED_ON_L1']) {
  for (const execution of ['SUCCEEDED','REVERTED','UNKNOWN']) check(() => {
    const expected = finality.startsWith('ACCEPTED') ? execution === 'SUCCEEDED' ? 'confirmed' : execution === 'REVERTED' ? 'failed' : 'unknown' : 'unknown';
    assert.equal(starknetReceiptOutcome({transaction_hash:'0x123',finality_status:finality,execution_status:execution},'0x123'), expected);
  });
}
check(() => assert.equal(starknetReceiptOutcome({transaction_hash:'0x124',finality_status:'ACCEPTED_ON_L2',execution_status:'SUCCEEDED'},'0x123'),'unknown'));
check(() => assert.equal(starknetReceiptOutcome(null,'0x123'),'unknown'));
check(() => assert.equal(isStarknetSubmissionUnknown(new StarknetSubmissionUnknown()),true));
check(() => assert.equal(isStarknetSubmissionUnknown(new Error('timeout')),false));
const review = {userId:'fixture-user',chainId:'SN_MAIN' as const,gasToken:'0x789',feeRecipient:'0xabc',maxAmountBaseUnits:'100',expiresAtEpochS:1200};
const withFee = () => {
  const d = fixture();
  d.message.Calls.push({To:'0x789',Selector:'transfer',Calldata:['0xabc','50','0']});
  return d;
};
check(() => validateStarknetSigningPayload(withFee(), calls, true, 1000, review));
check(() => assert.throws(() => validateStarknetSigningPayload(withFee(), calls, true, 1000)));
for (const mutate of [
  (d:any) => {d.message.Calls[1].To='0x999';},
  (d:any) => {d.message.Calls[1].Calldata[0]='0x999';},
  (d:any) => {d.message.Calls[1].Calldata[1]='101';},
  (d:any) => {d.message.Calls[1].Calldata[2]='1';},
  (d:any) => {d.message.Calls[1].Selector='approve';},
  (d:any) => {d.message.Calls.push(d.message.Calls[1]);},
]) check(() => {const d=withFee();mutate(d);assert.throws(() => validateStarknetSigningPayload(d,calls,true,1000,review));});
check(() => assert.throws(() => validateStarknetSigningPayload(withFee(),calls,true,1000,{...review,expiresAtEpochS:999})));
check(() => assert.throws(() => validateStarknetSigningPayload(withFee(),calls,true,1000,{...review,chainId:'SN_SEPOLIA'})));
console.log(`${checks} isolated Starknet safety checks passed; no live calls.`);
