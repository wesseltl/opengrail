import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runProviderSmoke} from '../scripts/solana-paper-provider-smoke.mjs';
import {runEvidenceAttempt} from '../scripts/solana-paper-evidence-runner.mjs';

const sol='So11111111111111111111111111111111111111112';
const mint='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:mint},quoteToken:{address:sol},liquidity:{usd:20000}}];
function quote(reverse=false,patch={}) {
  const inputMint=reverse?mint:sol,outputMint=reverse?sol:mint,inAmount=reverse?'50000000':'10000000',outAmount=reverse?'9500000':'50000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:reverse?'9300000':'49000000',swapMode:'ExactIn',transaction:null,
    requestId:reverse?'reverse-fixture':'forward-fixture',router:'metis',gasless:false,
    routePlan:[{bps:10000,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],inUsdValue:2,priceImpact:0.2,
    feeMint:mint,feeBps:20,signatureFeeLamports:0,prioritizationFeeLamports:0,rentFeeLamports:0,...patch};
}
const ok=body=>({status:200,body});
async function setup(t,replies) {
  const dir=await mkdtemp(join(tmpdir(),'og-reverse-diagnostic-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'journal.jsonl'),calls=[],waits=[];let now=1000;
  const options={path,tokenMint:mint,entryAmount:'10000000',reverseQuote:true,clock:()=>++now,
    wait:async ms=>{waits.push(ms);now+=ms;},fetcher:async(url,opts)=>{
      const u=new URL(url);calls.push({url:u,at:now});assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');
      assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.equal(u.searchParams.has('taker'),false);
      assert.deepEqual(opts.headers,{accept:'application/json'});
      assert.ok(calls.length<=replies.length);const reply=replies[calls.length-1];
      return new Response(JSON.stringify(reply.body),{status:reply.status,headers:reply.headers});
    }};
  const records=async()=> (await readFile(path,'utf8')).trimEnd().split('\n').map(JSON.parse);
  return {options,calls,waits,records};
}
test('403 remains denied; two separate zero-fee quotes retain exact raw reverse amount and no position',async t=>{
  const {options,calls,waits,records}=await setup(t,[{status:403,body:{error:'fixture forbidden'}},ok(quote()),ok(quote(true))]);
  const r=await runProviderSmoke(options),j=await records();
  assert.equal(calls.length,3);assert.equal(calls[0].url.hostname,'api.dexscreener.com');assert.equal(calls[1].url.hostname,'api.jup.ag');assert.equal(calls[2].url.hostname,'api.jup.ag');
  assert.equal(calls[2].url.searchParams.get('inputMint'),mint);assert.equal(calls[2].url.searchParams.get('outputMint'),sol);assert.equal(calls[2].url.searchParams.get('amount'),'50000000');
  assert.deepEqual(waits,[2100]);assert.ok(calls[2].at-calls[1].at>=2100);
  assert.equal(r.observations[0].httpStatus,403);assert.equal(r.observations[0].reason,'HTTP_STATUS');
  assert.deepEqual(r.observations.slice(1).map(o=>o.reason),['SIGNATURE_FEE_BELOW_MINIMUM','SIGNATURE_FEE_BELOW_MINIMUM']);
  assert.deepEqual(r.observations.slice(1).map(o=>o.networkCostScenario.totalScenarioLamports),['3126880','3126880']);
  assert.equal(r.reverseDiagnostic.status,'OBSERVED_QUOTE_ONLY');assert.equal(r.reverseDiagnostic.amountBasis,'RAW_FORWARD_QUOTE_OUTPUT_NOT_INVENTORY');
  assert.equal(r.reverseDiagnostic.forwardRequestId,'forward-fixture');assert.equal(r.reverseDiagnostic.reverseRequestId,'reverse-fixture');
  assert.equal(r.closedTrades,0);assert.equal(r.netRealizedPnl,null);assert.equal(r.fillAllowed,false);
  assert.deepEqual(j.map(x=>x.kind),['START','REQUEST','OBSERVATION','REQUEST','OBSERVATION','REVERSE_INTENT','REQUEST','OBSERVATION','REVERSE_OUTCOME','END']);
  assert.equal(j[0].method,'solana-provider-smoke-v23');assert.equal(j[5].amount,'50000000');assert.equal(j[7].request.amount,j[5].amount);
  assert.equal(JSON.parse(j[7].receipt.body).signatureFeeLamports,0);assert.deepEqual(j.at(-1).result,r);
  assert.ok(j.filter(x=>x.kind==='OBSERVATION').every(x=>x.inspection.fillAllowed===false));
});
test('a rejected or stale forward observation does not trigger a reverse request',async t=>{
  for(const forward of [ok(quote(false,{transaction:'fixture invalid'})),ok(quote(false,{outAmount:'0'})),{...ok(quote()),headers:{age:'2'}},{status:429,body:{error:'fixture rate limited'}}]) {
    const {options,calls,waits}=await setup(t,[ok(pool),forward]);const r=await runProviderSmoke(options);
    assert.equal(r.reverseDiagnostic.status,'SKIPPED');assert.equal(r.reverseDiagnostic.reason,'FORWARD_NOT_ELIGIBLE_FOR_COST_DIAGNOSTIC');assert.equal(calls.length,2);assert.deepEqual(waits,[]);
  }
});
test('too early wake or expired forward quote cannot trigger the reverse request',async t=>{
  const a=await setup(t,[ok(pool),ok(quote())]);const r=await runProviderSmoke({...a.options,wait:async()=>{}});
  assert.equal(r.reverseDiagnostic.reason,'REVERSE_CADENCE_UNVERIFIED');assert.equal(a.calls.length,2);
  const b=await setup(t,[ok(pool),ok(quote(false,{expireAt:new Date(2000).toISOString()}))]);
  const s=await runProviderSmoke(b.options);assert.equal(s.reverseDiagnostic.reason,'FORWARD_DIAGNOSTIC_EXPIRED');assert.equal(b.calls.length,2);
});
test('wrong reverse amount, reused quote ID and rate limiting remain terminal diagnostic failures',async t=>{
  for(const [reverse,reason] of [[ok(quote(true,{inAmount:'49999999'})),'EXACT_INPUT'],[ok(quote(true,{requestId:'forward-fixture'})),'REUSED_QUOTE_ID'],[{status:429,body:{error:'fixture rate limited'}},'HTTP_STATUS']]) {
    const {options,calls}=await setup(t,[ok(pool),ok(quote()),reverse]);const r=await runProviderSmoke(options);
    assert.equal(r.reverseDiagnostic.status,'REJECTED');assert.equal(r.reverseDiagnostic.reason,reason);assert.equal(calls.length,3);assert.equal(r.netRealizedPnl,null);
  }
});
test('same admission inspector through existing evidence entrypoint keeps 403 and all-zero quote blocked',async t=>{
  const policy={maxAgeMs:10000,minPoolUsd:10000,maxImpactBps:100};
  const a=await setup(t,[{status:403,body:{error:'fixture forbidden'}}]);const r=await runEvidenceAttempt({...a.options,policy});
  assert.equal(r.status,'POOL_REJECTED');assert.equal(a.calls.length,1);assert.equal(r.netRealizedPnl,null);
  const b=await setup(t,[ok(pool),ok(quote())]);const s=await runEvidenceAttempt({...b.options,policy});
  assert.equal(s.status,'BUY_QUOTE_REJECTED');assert.equal(b.calls.length,2);assert.equal(s.netRealizedPnl,null);
  assert.equal((await b.records())[4].inspection.reason,'SIGNATURE_FEE_BELOW_MINIMUM');
});
