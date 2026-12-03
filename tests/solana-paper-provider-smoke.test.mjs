import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runProviderSmoke} from '../scripts/solana-paper-provider-smoke.mjs';

const token='11111111111111111111111111111112',sol='So11111111111111111111111111111111111111112';
const pool=[{chainId:'solana',pairAddress:'11111111111111111111111111111113',baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
const quote={inputMint:sol,outputMint:token,inAmount:'10000000',outAmount:'50000000',otherAmountThreshold:'49000000',swapMode:'ExactIn',transaction:null,requestId:'fixture',routePlan:[{}],priceImpact:0.2,feeMint:token,feeBps:20,signatureFeeLamports:5000,prioritizationFeeLamports:0,rentFeeLamports:0};
async function setup(t,replies) {
  const dir=await mkdtemp(join(tmpdir(),'og-smoke-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'smoke.jsonl'),calls=[];let now=1000;
  const options={path,tokenMint:token,entryAmount:'10000000',clock:()=>++now,fetcher:async(url,opts)=>{
    calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
    assert.deepEqual(opts.headers,{accept:'application/json'});assert.equal(new URL(url).searchParams.has('taker'),false);
    const reply=replies[calls.length-1];if(reply instanceof Error)throw reply;return new Response(JSON.stringify(reply.body),{status:reply.status});
  }};
  const records=async()=> (await readFile(path,'utf8')).trimEnd().split('\n').map(JSON.parse);
  return {options,calls,records,dir};
}
const ok=body=>({body,status:200});
test('DNS failure still probes Jupiter independently and retains exact HTTP rejection',async t=>{
  const {options,calls,records}=await setup(t,[new TypeError('fetch failed',{cause:{code:'EAI_AGAIN'}}),{status:401,body:{error:'fixture auth required'}}]);
  const r=await runProviderSmoke(options),j=await records();
  assert.equal(calls.length,2);assert.equal(new URL(calls[1]).searchParams.get('amount'),'10000000');
  assert.equal(r.observations[0].failure,'EAI_AGAIN');assert.equal(r.observations[0].httpStatus,null);
  assert.equal(r.observations[1].httpStatus,401);assert.equal(r.observations[1].reason,'HTTP_STATUS');
  assert.deepEqual(j.map(x=>x.kind),['START','REQUEST','OBSERVATION','REQUEST','OBSERVATION','END']);
  assert.equal(j[4].receipt.body,'{"error":"fixture auth required"}');assert.deepEqual(j[5].result,r);
  assert.equal(r.fillAllowed,false);assert.equal(r.netRealizedPnl,null);
});
test('screened pool and quote do not grant fill permission, missing fee is not zero',async t=>{
  const {options,records}=await setup(t,[ok(pool),ok({...quote,rentFeeLamports:undefined})]);
  const r=await runProviderSmoke(options),j=await records();
  assert.equal(r.sourceMode,'INJECTED_FIXTURE_OR_TRANSPORT');assert.equal(r.observations[0].status,'SCREENED_POOL_ONLY');
  assert.equal(r.observations[1].status,'QUOTE_EVIDENCE_ONLY');assert.deepEqual(r.observations[1].missingNetworkFees,['rentFeeLamports']);
  assert.equal(j[4].inspection.networkFees.prioritizationFeeLamports,'0');assert.equal(j[4].inspection.networkFees.rentFeeLamports,null);
  assert.equal(r.closedTrades,0);assert.equal(r.fillAllowed,false);
});
test('transaction-bearing quote is rejected even with a valid pool',async t=>{
  const {options}=await setup(t,[ok(pool),ok({...quote,transaction:'fixture-not-a-transaction'})]);
  assert.equal((await runProviderSmoke(options)).observations[1].reason,'NOT_QUOTE_ONLY');
});
test('exclusive journal refuses rerun before another request',async t=>{
  const {options,calls,records}=await setup(t,[ok(pool),ok(quote)]);await runProviderSmoke(options);const before=await records();
  await assert.rejects(runProviderSmoke(options),/EEXIST/);assert.equal(calls.length,2);assert.deepEqual(await records(),before);
});
test('invalid mint, timeout and non-private directory refuse before transport',async t=>{
  const {options,calls,dir}=await setup(t,[]);
  await assert.rejects(runProviderSmoke({...options,tokenMint:sol}),/MINT/);
  await assert.rejects(runProviderSmoke({...options,timeoutMs:10001}),/TIMEOUT/);
  await chmod(dir,0o755);await assert.rejects(runProviderSmoke(options),/PRIVATE_DIRECTORY_REQUIRED/);assert.equal(calls.length,0);
});
