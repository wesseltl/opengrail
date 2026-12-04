import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runProviderSmoke} from '../scripts/solana-paper-provider-smoke.mjs';
import {runEvidenceAttempt} from '../scripts/solana-paper-evidence-runner.mjs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const SOL='So11111111111111111111111111111111111111112';
const mint='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:mint},quoteToken:{address:SOL},liquidity:{usd:20000}}];
async function fixture(t,priority,extra={}) {
  const dir=await mkdtemp(join(tmpdir(),'og-coverage-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  let now=1000,quotes=0;
  return {path:join(dir,'journal.jsonl'),tokenMint:mint,entryAmount:'10000000',clock:()=>++now,
    wait:async ms=>{now+=ms;},reverseQuote:true,fetcher:async(url,opts)=>{
      const u=new URL(url);assert.equal(opts.method,'GET');assert.equal(u.searchParams.has('taker'),false);
      if(u.hostname==='api.dexscreener.com') return new Response(JSON.stringify(pool));
      assert.equal(u.hostname,'api.jup.ag');
      const reverse=quotes++===1;
      const inputMint=reverse?mint:SOL,outputMint=reverse?SOL:mint,amount=reverse?'50000000':'10000000';
      assert.equal(u.searchParams.get('inputMint'),inputMint);assert.equal(u.searchParams.get('outputMint'),outputMint);
      assert.equal(u.searchParams.get('amount'),amount);
      const quote={inputMint,outputMint,inAmount:amount,outAmount:reverse?'9900000':'50000000',
        otherAmountThreshold:reverse?'9800000':'49000000',swapMode:'ExactIn',transaction:null,requestId:`fixture-${quotes}`,
        routePlan:[{}],priceImpact:0.2,feeMint:SOL,feeBps:20,router:'metis',gasless:false,
        signatureFeeLamports:0,rentFeeLamports:0,...(priority===undefined?{}:{prioritizationFeeLamports:priority}),...extra};
      return new Response(JSON.stringify(quote));
    }};
}
for(const [priority,expected,basis,reported] of [
  [0,'140000','MODELLED_COMPUTE_FEE_ONLY_TIPS_UNKNOWN','0'],
  [undefined,'140000','MODELLED_COMPUTE_FEE_ONLY_TIPS_UNKNOWN',null],
  [50000,'140000','MODELLED_COMPUTE_FEE_ONLY_TIPS_UNKNOWN','50000'],
  [250000,'250000','REPORTED_COMBINED_UNVERIFIED','250000']
]) test(`both quote directions retain explicit priority/tip coverage: ${priority}`,async t=>{
  const o=await fixture(t,priority),r=await runProviderSmoke(o);
  assert.equal(r.reverseDiagnostic.status,'OBSERVED_QUOTE_ONLY');
  const records=(await readFile(o.path,'utf8')).trimEnd().split('\n').map(JSON.parse);
  const quotes=records.filter(x=>x.kind==='OBSERVATION'&&x.request.kind==='QUOTE');assert.equal(quotes.length,2);
  for(const [i,q] of quotes.entries()) {
    const s=q.networkCostScenario;
    assert.equal(q.inspection.reason,'SIGNATURE_FEE_BELOW_MINIMUM');
    assert.equal(s.method,'solana-no-taker-network-stress-v2');
    assert.equal(s.components.prioritizationFeeLamports.scenarioLamports,expected);
    assert.equal(s.components.prioritizationFeeLamports.reportedLamports,reported);
    assert.equal(s.totalScenarioLamports,String(2986880n+BigInt(expected)));
    assert.deepEqual(s.coverage,{priorityAndTips:basis,separateTipLamports:null,rent:'DEPOSIT_ASSUMED_NOT_REFUNDED',completeExecutionCost:false});
    assert.deepEqual(s,r.observations[i+1].networkCostScenario);
    assert.equal(s.fillAllowed,false);assert.equal(s.netRealizedPnl,null);
  }
  assert.equal(r.closedTrades,0);assert.equal(r.netRealizedPnl,null);
});
test('malformed combined priority/tip amount does not produce a scenario or reverse quote',async t=>{
  const o=await fixture(t,-1),r=await runProviderSmoke(o);
  assert.equal(r.observations[1].networkCostScenario,null);
  assert.equal(r.reverseDiagnostic.status,'SKIPPED');
});
test('shared admission inspector retains v19 rejection even with a valid DEX pool',async t=>{
  const o=await fixture(t,0),r=await runEvidenceAttempt({...o,policy:{maxAgeMs:10000,minPoolUsd:10000,maxImpactBps:100}});
  const records=(await readFile(o.path,'utf8')).trimEnd().split('\n').map(JSON.parse);
  assert.equal(r.status,'BUY_QUOTE_REJECTED');
  assert.equal(records[4].inspection.reason,'SIGNATURE_FEE_BELOW_MINIMUM');
  assert.equal(r.fillAllowed,false);assert.equal(r.netRealizedPnl,null);
});
