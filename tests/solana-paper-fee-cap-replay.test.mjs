import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runFeeCapSeries} from '../scripts/solana-paper-fee-cap-series.mjs';
import {replayFeeCapSeries} from '../scripts/solana-paper-fee-cap-replay.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112',pair='11111111111111111111111111111113';
const encode=rows=>rows.map(x=>JSON.stringify(x)).join('\n')+'\n';
async function fixture(t,denial=false) {
  const root=await mkdtemp(join(tmpdir(),'fee-cap-replay-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const path=join(root,'journal.jsonl');let at=1000,n=0;
  const fetcher=async url=>{
    const q=new URL(url).searchParams,buy=q.get('inputMint')===sol,i=n++;at++;
    const body=i===0?[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}]:{
      inputMint:q.get('inputMint'),outputMint:q.get('outputMint'),inAmount:q.get('amount'),outAmount:buy?String(50000000+i):'9900000',otherAmountThreshold:buy?'49000000':'9800000',requestId:'synthetic-'+i,swapMode:'ExactIn',transaction:null,router:'metis',mode:i===3?'ultra':'manual',gasless:false,
      routePlan:i===4?[{}]:[{bps:10000,swapInfo:{ammKey:pair,label:'fixture',inputMint:q.get('inputMint'),outputMint:q.get('outputMint')}}],priceImpact:0.2,feeMint:q.get('outputMint'),feeBps:20,signatureFeeLamports:0,prioritizationFeeLamports:150000,rentFeeLamports:0};
    return new Response(JSON.stringify(body),{status:denial&&i===0?403:200});
  };
  const result=await runFeeCapSeries({path,tokenMint:token,fetcher,clock:()=>at,wait:async()=>{at+=2100;}});
  const raw=await readFile(path,'utf8'),rows=raw.trimEnd().split('\n').map(JSON.parse);
  return {result,raw,rows,path,calls:()=>n};
}

test('offline replay recomputes real diagnostic entry journal including changed and unknown routes',async t=>{
  const f=await fixture(t);assert.equal(f.calls(),7);
  const verified=replayFeeCapSeries(f.raw);
  assert.deepEqual(verified.result,f.result);assert.equal(verified.status,'REPLAYED_DIAGNOSTIC_ONLY');
  assert.equal(verified.providerAuthenticated,false);assert.equal(verified.result.completeExecutionCost,false);
  assert.equal(verified.result.fillAllowed,false);assert.equal(verified.result.netRealizedPnl,null);
  assert.equal(verified.result.cases[2].control,'ROUTE_OR_MODE_CHANGED');assert.equal(verified.result.cases[3].control,'UNVERIFIED_ROUTE_IDENTITY');
  assert.equal(f.calls(),7);assert.equal(await readFile(f.path,'utf8'),f.raw);
});
test('rejects altered request amount, receipt, diagnostic and terminal claims',async t=>{
  const f=await fixture(t);
  const patches=[
    [r=>{r[6].request.base.amount='1';},/REQUEST/],
    [r=>{const b=JSON.parse(r[4].receipt.body);b.prioritizationFeeLamports=1;r[4].receipt.body=JSON.stringify(b);},/OBSERVATION/],
    [r=>{r[5].reportedCombinedLamports='0';},/DIAGNOSTIC/],
    [r=>{r.at(-1).result.fillAllowed=true;r.at(-1).result.netRealizedPnl=1;},/END/],
    [r=>{r[4].receipt.requestedAt=r[2].receipt.receivedAt+2099;},/CADENCE/],
    [r=>{r[4].receipt.cacheAgeSeconds=1;},/RECEIPT_FIELDS/],
    [r=>{r[0].policy.minPoolUsd=1;},/START/],
    [r=>{r[3].seq=2;},/REQUEST/]
  ];
  for(const [mutate,reason] of patches){const rows=structuredClone(f.rows);mutate(rows);assert.throws(()=>replayFeeCapSeries(encode(rows)),reason);}
});
test('rejects stopped, partial, appended, noncanonical and oversized input',async t=>{
  const f=await fixture(t),stopped=await fixture(t,true);
  assert.equal(stopped.result.status,'STOPPED');assert.throws(()=>replayFeeCapSeries(stopped.raw),/RECORD_COUNT/);
  assert.throws(()=>replayFeeCapSeries(f.raw.slice(0,-1)),/BOUND_OR_PARTIAL/);
  assert.throws(()=>replayFeeCapSeries(encode(f.rows.slice(0,-1))),/RECORD_COUNT/);
  assert.throws(()=>replayFeeCapSeries(f.raw+'{}\n'),/RECORD_COUNT/);
  assert.throws(()=>replayFeeCapSeries(f.raw.replace('{"seq":1,','{"seq":1,"seq":1,')),/NONCANONICAL_RECORD/);
  assert.throws(()=>replayFeeCapSeries('x'.repeat(24*1024*1024)+'\n'),/BOUND_OR_PARTIAL/);
});
