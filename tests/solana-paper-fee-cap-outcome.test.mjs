import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runFeeCapSeries} from '../scripts/solana-paper-fee-cap-series.mjs';
import {replayFeeCapOutcome,replayFeeCapSeries} from '../scripts/solana-paper-fee-cap-replay.mjs';
const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112',pair='11111111111111111111111111111113';
async function fixture(t,{failureAt=-1,respond,early=false}={}) {
  const root=await mkdtemp(join(tmpdir(),'og-outcome-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const path=join(root,'journal.jsonl');let at=1000,n=0;
  const fetcher=async url=>{
    const q=new URL(url).searchParams,buy=q.get('inputMint')===sol,i=n++;at++;
    const body=i===0?[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}]:{
      inputMint:q.get('inputMint'),outputMint:q.get('outputMint'),inAmount:q.get('amount'),outAmount:buy?'50000000':'9900000',otherAmountThreshold:buy?'49000000':'9800000',requestId:'synthetic-'+i,swapMode:'ExactIn',transaction:null,router:'metis',mode:'manual',gasless:false,
      routePlan:[{bps:10000,swapInfo:{ammKey:pair,label:'fixture',inputMint:q.get('inputMint'),outputMint:q.get('outputMint')}}],priceImpact:0.2,feeMint:q.get('outputMint'),feeBps:20,
      signatureFeeLamports:0,prioritizationFeeLamports:150000,rentFeeLamports:0};
    return i===failureAt?respond(body):new Response(JSON.stringify(body));
  };
  const result=await runFeeCapSeries({path,tokenMint:token,fetcher,clock:()=>at,wait:async()=>{at+=early?1:2100;}});
  return {path,result,raw:await readFile(path,'utf8'),calls:n};
}
const encode=rows=>rows.map(x=>JSON.stringify(x)).join('\n')+'\n';
const rows=raw=>raw.trimEnd().split('\n').map(JSON.parse);
function verified(f,reason,count) {
  const r=replayFeeCapOutcome(f.raw);
  assert.equal(f.calls,count);assert.equal(r.status,'REPLAYED_STOP_ONLY');assert.equal(r.providerAuthenticated,false);
  assert.deepEqual(r.result,f.result);assert.equal(r.result.reason,reason);assert.equal(r.result.fillAllowed,false);
  assert.equal(r.result.closedTrades,0);assert.equal(r.result.netRealizedPnl,null);assert.equal(r.result.completeExecutionCost,false);
  assert.throws(()=>replayFeeCapSeries(f.raw));
}
test('terminal pool denial and DNS error independently replay without subsequent requests',async t=>{
  for(const status of [401,403,429]) verified(await fixture(t,{failureAt:0,respond:()=>new Response(null,{status})}),'PROVIDER_ACCESS_OR_RATE_LIMIT',1);
  verified(await fixture(t,{failureAt:0,respond:()=>{throw new Error('fixture',{cause:{code:'EAI_AGAIN'}});}}),'EAI_AGAIN',1);
});
test('a below-exact combined fee and subsequent Jupiter denial preserve verified prefix',async t=>{
  verified(await fixture(t,{failureAt:5,respond:b=>new Response(JSON.stringify({...b,prioritizationFeeLamports:149999}))}),'EXACT_COMBINED_BELOW_REQUESTED',6);
  verified(await fixture(t,{failureAt:3,respond:()=>new Response('denied',{status:403})}),'PROVIDER_ACCESS_OR_RATE_LIMIT',4);
});
test('cache rejection and duplicate IDs independently replay, without a fill',async t=>{
  verified(await fixture(t,{failureAt:2,respond:b=>new Response(JSON.stringify(b),{headers:{age:'1'}})}),'HTTP_CACHE_AGE',3);
  verified(await fixture(t,{failureAt:2,respond:b=>new Response(JSON.stringify({...b,requestId:'synthetic-1'}))}),'REUSED_QUOTE_ID',3);
});
test('refuse modified reason, forged prefix, trailing records, missing end and unrecorded timing stop',async t=>{
  const f=await fixture(t,{failureAt:5,respond:b=>new Response(JSON.stringify({...b,prioritizationFeeLamports:149999}))});
  let r=rows(f.raw);r.at(-1).result.reason='COMBINED_COST_UNAVAILABLE';assert.throws(()=>replayFeeCapOutcome(encode(r)),/END/);
  r=rows(f.raw);r[4].receipt.body='{}';assert.throws(()=>replayFeeCapOutcome(encode(r)),/OBSERVATION/);
  r=rows(f.raw);r.push({seq:r.length+1,kind:'END'});assert.throws(()=>replayFeeCapOutcome(encode(r)),/TRAILING_RECORDS/);
  assert.throws(()=>replayFeeCapOutcome(encode(rows(f.raw).slice(0,-1))),/END/);
  const early=await fixture(t,{early:true});assert.equal(early.result.reason,'SERIES_CADENCE');assert.throws(()=>replayFeeCapOutcome(early.raw),/RECEIPT/);
  assert.equal(await readFile(f.path,'utf8'),f.raw);
});
test('completed series retains the exact v40 outcome and no qualification',async t=>{
  const f=await fixture(t);assert.equal(f.calls,7);assert.deepEqual(replayFeeCapOutcome(f.raw),replayFeeCapSeries(f.raw));
});
