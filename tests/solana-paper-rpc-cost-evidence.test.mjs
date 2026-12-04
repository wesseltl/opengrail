import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectRpcCostEvidence,rpcCostRequests} from '../scripts/solana-paper-rpc-cost-evidence.mjs';
const fixture=()=>rpcCostRequests().map((request,i)=>({request,requestedAt:1000+100*i,receivedAt:1050+100*i,
  failure:null,httpStatus:200,cacheAgeSeconds:null,body:JSON.stringify({jsonrpc:'2.0',id:request.id,
    result:[1000,[{slot:999,prioritizationFee:100001},{slot:1000,prioritizationFee:20}],1600000,1002][i]})}));
const set=(rows,i,result)=>{rows[i].body=JSON.stringify({jsonrpc:'2.0',id:i+1,result});};
const inspect=rows=>inspectRpcCostEvidence(rows,1400);
test('ceiling conversion and reserve are separate, partial, unauthenticated',()=>{
  const rows=fixture(),r=inspect(rows);
  assert.equal(r.status,'SUPPLIED_RPC_DIAGNOSTIC_ONLY');
  assert.equal(r.modelledComputeFeeLamports,'140002');
  assert.equal(r.modelledDepositReserveLamports,'3200000');
  assert.equal(r.partialScenarioLamports,'3350002');
  assert.equal(r.separateTipLamports,null);assert.equal(r.completeExecutionCost,false);
  assert.equal(r.fillAllowed,false);assert.equal(r.netRealizedPnl,null);assert.deepEqual(r.receipts,rows);
});
test('zero samples do not imply zero compute fees; reported rent is retained',()=>{
  const rows=fixture();set(rows,1,[{slot:1000,prioritizationFee:0}]);set(rows,2,1000000);
  const r=inspect(rows);assert.equal(r.peakObservedMicroLamportsPerCU,'0');
  assert.equal(r.modelledComputeFeeLamports,'140000');assert.equal(r.reportedMinimumPer165ByteAccountLamports,'1000000');
  assert.equal(r.modelledDepositReserveLamports,'2976880');
});
test('reject missing or unsafe integer fees and zero rent',()=>{
  for(const value of [null,-1,0,9007199254740992]) {const rows=fixture();set(rows,2,value);assert.equal(inspect(rows).status,'REJECTED');}
  for(const value of [null,-1,1.5,9007199254740992]) {const rows=fixture();set(rows,1,[{slot:1000,prioritizationFee:value}]);assert.equal(inspect(rows).status,'REJECTED');}
});
test('reject stale, future and duplicate slots',()=>{
  for(const slots of [[900],[1003],[1000,1000]]) {const rows=fixture();set(rows,1,slots.map(slot=>({slot,prioritizationFee:1})));assert.equal(inspect(rows).status,'REJECTED');}
  const rows=fixture();set(rows,3,1040);assert.equal(inspect(rows).reason,'SLOT_WINDOW');
});
test('reject wrong request, response ID, HTTP errors, cache and stale times',()=>{
  const mutations=[r=>r[0].request.method='getBalance',r=>r[1].body='{"jsonrpc":"2.0","id":1,"result":[]}',
    r=>r[1].httpStatus=403,r=>r[1].cacheAgeSeconds=1,r=>r[1].requestedAt=1,r=>r[1].body='{"jsonrpc":"2.0","id":2,"error":null,"result":[]}'];
  for(const mutate of mutations){const rows=fixture();mutate(rows);assert.equal(inspect(rows).status,'REJECTED');}
  assert.equal(inspectRpcCostEvidence(fixture(),20000).reason,'RECEIPT_TIME');
});
