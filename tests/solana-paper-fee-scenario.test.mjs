import {test} from 'node:test';
import assert from 'node:assert/strict';
import {feeScenario} from '../scripts/solana-paper-fee-scenario.mjs';
const sol='So11111111111111111111111111111111111111112';
const mint='11111111111111111111111111111112';
function observation(fees={},side='buy',reason='SIGNATURE_FEE_BELOW_MINIMUM') {
  const inputMint=side==='buy'?sol:mint,outputMint=side==='buy'?mint:sol,amount=side==='buy'?'10000000':'49750000';
  const body={router:'metis',gasless:false,transaction:null,inputMint,outputMint,inAmount:amount,requestId:side,...fees};
  return {request:{provider:'JUPITER_SWAP_V2',kind:'QUOTE',inputMint,outputMint,amount},receipt:{failure:null,httpStatus:200,body:JSON.stringify(body),requestedAt:1000,receivedAt:1001},inspection:reason?{status:'REJECTED',reason}:{status:'QUOTE_EVIDENCE_ONLY'}};
}
test('all-zero quote stays non-executable; model is explicit and includes no trade fee',()=>{
  const o=observation({signatureFeeLamports:0,prioritizationFeeLamports:0,rentFeeLamports:0});
  const s=feeScenario(o);
  assert.equal(s.totalScenarioLamports,'3126880');
  assert.deepEqual(Object.values(s.components).map(c=>c.reportedLamports),['0','0','0']);
  assert.deepEqual(Object.values(s.components).map(c=>c.scenarioLamports),['10000','140000','2976880']);
  assert.ok(Object.values(s.components).every(c=>c.provenance==='MODELLED_SCENARIO_FLOOR'));
  assert.equal(s.fillAllowed,false);assert.equal(s.netRealizedPnl,null);assert.equal(s.guaranteedUpperBound,false);
  assert.equal(s.includesTradeFees,false);assert.equal(o.inspection.reason,'SIGNATURE_FEE_BELOW_MINIMUM');
});
test('missing values remain null in provenance and never silently become zero',()=>{
  const s=feeScenario(observation({},'buy',null));
  assert.equal(s.totalScenarioLamports,'3126880');
  assert.ok(Object.values(s.components).every(c=>c.reportedLamports===null));
});
test('larger reported values replace scenario floors, not add to them',()=>{
  const s=feeScenario(observation({signatureFeeLamports:15000,prioritizationFeeLamports:250000,rentFeeLamports:4000000},'sell',null));
  assert.equal(s.totalScenarioLamports,'4265000');
  assert.ok(Object.values(s.components).every(c=>c.provenance==='REPORTED_QUOTE_ONLY'));
  assert.equal(s.inputMint,mint);assert.equal(s.inputAmount,'49750000');assert.equal(s.outputMint,sol);
});
test('other rejected quotes, missing transport and wrong mints receive no estimate',()=>{
  assert.equal(feeScenario(observation({},'buy','IMPACT')),null);
  const a=observation();a.receipt.failure='HTTP_CACHE_AGE';assert.equal(feeScenario(a),null);
  const b=observation();b.request.amount='1';assert.equal(feeScenario(b),null);
  assert.equal(feeScenario(observation({gasless:true})),null);
  assert.equal(feeScenario(observation({transaction:'not-null'})),null);
});
test('malformed provider costs are not repaired',()=>{
  for(const value of [-1,0.5,'10000',Number.MAX_SAFE_INTEGER+1])
    assert.equal(feeScenario(observation({signatureFeeLamports:value})),null);
});

import {runProviderSmoke} from '../scripts/solana-paper-provider-smoke.mjs';
import {runEvidenceAttempt} from '../scripts/solana-paper-evidence-runner.mjs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:mint},quoteToken:{address:sol},liquidity:{usd:20000}}];
const zeroQuote={inputMint:sol,outputMint:mint,inAmount:'10000000',outAmount:'50000000',otherAmountThreshold:'49000000',swapMode:'ExactIn',transaction:null,requestId:'fixture',routePlan:[{}],priceImpact:0.2,feeMint:mint,feeBps:20,router:'metis',gasless:false,signatureFeeLamports:0,prioritizationFeeLamports:0,rentFeeLamports:0};
async function options(t,poolStatus) {
  const dir=await mkdtemp(join(tmpdir(),'og-cost-scenario-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  let now=1000;
  return {path:join(dir,'journal.jsonl'),tokenMint:mint,entryAmount:'10000000',clock:()=>++now,fetcher:async(url,opts)=>{
    assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.cache,'no-store');
    const u=new URL(url);assert.equal(u.searchParams.has('taker'),false);
    if(u.hostname==='api.dexscreener.com') return new Response(JSON.stringify(poolStatus===200?pool:{error:'fixture forbidden'}),{status:poolStatus});
    assert.equal(u.hostname,'api.jup.ag');assert.equal(u.searchParams.get('amount'),'10000000');
    return new Response(JSON.stringify(zeroQuote),{status:200});
  }};
}
test('actual provider smoke retains 403, zero-fee rejection and separate scenario',async t=>{
  const o=await options(t,403);const r=await runProviderSmoke(o);
  const records=(await readFile(o.path,'utf8')).trimEnd().split('\n').map(JSON.parse);
  assert.equal(r.observations[0].httpStatus,403);assert.equal(r.observations[0].networkCostScenario,null);
  assert.equal(r.observations[1].reason,'SIGNATURE_FEE_BELOW_MINIMUM');
  assert.equal(r.observations[1].networkCostScenario.totalScenarioLamports,'3126880');
  assert.deepEqual(records[4].networkCostScenario,r.observations[1].networkCostScenario);
  assert.equal(JSON.parse(records[4].receipt.body).signatureFeeLamports,0);
  assert.equal(records[0].method,'solana-provider-smoke-v22');
  assert.equal(r.fillAllowed,false);assert.equal(r.closedTrades,0);assert.equal(r.netRealizedPnl,null);
});
test('actual read-only evidence entrypoint still rejects zero fee with a valid pool',async t=>{
  const o=await options(t,200);const r=await runEvidenceAttempt({...o,policy:{maxAgeMs:10000,minPoolUsd:10000,maxImpactBps:100}});
  const records=(await readFile(o.path,'utf8')).trimEnd().split('\n').map(JSON.parse);
  assert.equal(r.status,'BUY_QUOTE_REJECTED');assert.equal(records[4].inspection.reason,'SIGNATURE_FEE_BELOW_MINIMUM');
  assert.equal(Object.hasOwn(records[4],'networkCostScenario'),false);
  assert.equal(r.fillAllowed,false);assert.equal(r.closedTrades,0);assert.equal(r.netRealizedPnl,null);
});
