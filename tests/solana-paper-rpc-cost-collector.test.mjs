import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectRpcCostEvidence} from '../scripts/solana-paper-rpc-cost-collector.mjs';
import {rpcCostRequests,inspectRpcCostEvidence} from '../scripts/solana-paper-rpc-cost-evidence.mjs';
const values=[1000,[{slot:999,prioritizationFee:100001}],1600000,1002];
async function fixture(t,respond) {
  const root=await mkdtemp(join(tmpdir(),'og-rpc-fixture-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const path=join(root,'rpc.jsonl'),calls=[];let now=1000;
  const fetcher=async(url,options)=>{
    const {endpoint,...payload}=rpcCostRequests()[calls.length];
    assert.equal(url,endpoint);assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');
    assert.deepEqual(JSON.parse(options.body),payload);assert.equal(options.headers.authorization,undefined);
    calls.push(payload);
    return respond?respond(payload):new Response(JSON.stringify({jsonrpc:'2.0',id:payload.id,result:values[payload.id-1]}));
  };
  const run=()=>collectRpcCostEvidence({path,fetcher,clock:()=>++now});
  const journal=async()=>(await readFile(path,'utf8')).trim().split('\n').map(JSON.parse);
  return {root,path,calls,run,journal};
}
test('actual collector retains four fixed requests and offline reproducible partial cost',async t=>{
  const f=await fixture(t),result=await f.run(),rows=await f.journal();
  assert.equal(f.calls.length,4);assert.equal(result.sourceMode,'INJECTED_FIXTURE_OR_TRANSPORT');
  assert.equal(result.inspection.modelledComputeFeeLamports,'140002');assert.equal(result.fillAllowed,false);
  assert.equal(result.inspection.completeExecutionCost,false);assert.equal(result.netRealizedPnl,null);
  const receipts=rows.filter(x=>x.kind==='RECEIPT').map(x=>x.receipt);
  assert.deepEqual(inspectRpcCostEvidence(receipts,result.evaluatedAt),result.inspection);
  assert.deepEqual(rows.map(x=>x.seq),[1,2,3,4,5,6,7,8,9,10]);
  await assert.rejects(f.run(),{code:'EEXIST'});assert.equal(f.calls.length,4);
  assert.deepEqual(await f.journal(),rows);
});
test('HTTP denial and rate limit stop after one request, retain response',async t=>{
  for(const status of [401,403,429,503]) {
    const f=await fixture(t,()=>new Response('denied',{status})),r=await f.run();
    assert.equal(r.receiptCount,1);assert.equal(r.inspection.reason,'HTTP_STATUS');
    const row=(await f.journal())[2].receipt;assert.equal(row.httpStatus,status);assert.equal(row.body,'denied');
  }
});
test('RPC error and incorrect response ID stop without additional calls',async t=>{
  for(const body of ['{"jsonrpc":"2.0","id":1,"error":{"code":-1}}','{"jsonrpc":"2.0","id":2,"result":1000}','invalid']) {
    const f=await fixture(t,()=>new Response(body)),r=await f.run();assert.equal(r.receiptCount,1);assert.equal(r.inspection.status,'REJECTED');
    assert.equal((await f.journal())[2].receipt.body,body);
  }
});
test('cached and oversized replies are rejected without retaining partial content',async t=>{
  for(const [response,reason] of [[()=>new Response('x',{headers:{age:'1'}}),'HTTP_CACHE_AGE'],[()=>new Response('x'.repeat(65537)),'BODY_BOUND']]) {
    const f=await fixture(t,response),r=await f.run();assert.equal(r.inspection.reason,reason);assert.equal(r.receiptCount,1);
    assert.equal((await f.journal())[2].receipt.body,'');
  }
});
test('network failure is retained, no fallback or retry',async t=>{
  const f=await fixture(t,()=>{throw new Error('fetch failed',{cause:{code:'EAI_AGAIN'}});});
  const r=await f.run();assert.equal(r.receiptCount,1);assert.equal(r.inspection.reason,'EAI_AGAIN');
  assert.equal((await f.journal())[2].receipt.httpStatus,null);
});
test('nonprivate directory is refused before transport',async t=>{
  const f=await fixture(t);await chmod(f.root,0o755);await assert.rejects(f.run(),/PRIVATE_DIRECTORY_REQUIRED/);assert.equal(f.calls.length,0);
});
