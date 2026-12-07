import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,mkdir,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runFeeCapSeries} from '../scripts/solana-paper-fee-cap-series.mjs';
import {reportFeeCapSeries} from '../scripts/solana-paper-fee-cap-report.mjs';
import {runPaperWorker} from '../scripts/solana-paper-worker.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112',pair='11111111111111111111111111111113';
async function fixture(t,denial=false) {
  const root=await mkdtemp(join(tmpdir(),'fee-cap-report-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const path=join(root,'journal.jsonl');let at=1000,n=0;
  const fetcher=async url=>{
    const q=new URL(url).searchParams,buy=q.get('inputMint')===sol,i=n++;at++;
    const body=i===0?[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}]:{
      inputMint:q.get('inputMint'),outputMint:q.get('outputMint'),inAmount:q.get('amount'),outAmount:buy?(i===3?'50000001':'50000000'):'9900000',otherAmountThreshold:buy?'49000000':'9800000',requestId:'synthetic-'+i,swapMode:'ExactIn',transaction:null,router:'metis',mode:i===5?'ultra':'manual',gasless:false,
      routePlan:[{bps:10000,swapInfo:{ammKey:pair,label:'fixture',inputMint:q.get('inputMint'),outputMint:q.get('outputMint')}}],priceImpact:0.2,feeMint:q.get('outputMint'),feeBps:20,
      signatureFeeLamports:i===3?undefined:i===5?5000:0,prioritizationFeeLamports:[0,0,10000,150001,149999,150000,150002][i],rentFeeLamports:i===4?undefined:0};
    return new Response(JSON.stringify(body),{status:denial&&i===0?403:200});
  };
  const result=await runFeeCapSeries({path,tokenMint:token,fetcher,clock:()=>at,wait:async()=>{at+=2100;}});
  return {root,path,result,raw:await readFile(path,'utf8'),calls:()=>n};
}

test('compares only equal input and reported route, and reports cost fields without assuming coverage',async t=>{
  const f=await fixture(t);assert.equal(f.calls(),7);
  const r=reportFeeCapSeries(f.raw),[aBuy,aReverse,bBuy,bReverse,cBuy,cReverse]=r.cases;
  assert.equal(r.journalSha256,createHash('sha256').update(f.raw).digest('hex'));
  assert.equal(aBuy.requestedRelation,'NOT_REQUESTED');assert.equal(aReverse.reportedCombinedLamports,'10000');
  assert.equal(bBuy.control,'SAME_ROUTE_AND_MODE');assert.equal(bBuy.comparison,'MATCHED_INPUT_AND_REPORTED_ROUTE');
  assert.equal(bBuy.requestedBroadcastFeeType,'maxCap');assert.equal(bBuy.requestedCombinedLamports,'150000');
  assert.equal(bBuy.requestedRelation,'ABOVE_REQUESTED_SUM');assert.equal(bBuy.descriptiveCombinedDeltaLamports,'150001');
  assert.equal(bBuy.reportedSignatureLamports,null);assert.equal(bBuy.signatureStatus,'UNAVAILABLE');
  assert.equal(bReverse.control,'SAME_ROUTE_AND_MODE');assert.equal(bReverse.sameInputAmount,false);
  assert.equal(bReverse.inputAmount,'50000001');assert.equal(bReverse.comparison,'NOT_MATCHED');
  assert.equal(bReverse.descriptiveCombinedDeltaLamports,null);assert.equal(bReverse.requestedRelation,'BELOW_REQUESTED_SUM');
  assert.equal(bReverse.reportedRentLamports,null);assert.equal(bReverse.rentStatus,'UNAVAILABLE');
  assert.equal(cBuy.sameInputAmount,true);assert.equal(cBuy.control,'ROUTE_OR_MODE_CHANGED');
  assert.equal(cBuy.descriptiveCombinedDeltaLamports,null);assert.equal(cBuy.requestedRelation,'AT_REQUESTED_SUM');
  assert.equal(cBuy.signatureStatus,'REPORTED_UNVERIFIED');assert.equal(cReverse.comparison,'MATCHED_INPUT_AND_REPORTED_ROUTE');
  assert.equal(cReverse.requestedBroadcastFeeType,'exactFee');assert.equal(cReverse.requestedRelation,'ABOVE_REQUESTED_SUM');
  assert.equal(cReverse.descriptiveCombinedDeltaLamports,'140002');
  assert.equal(aBuy.signatureStatus,'BELOW_MINIMUM');assert.equal(aBuy.rentStatus,'REPORTED_UNVERIFIED');
  for(const c of r.cases){assert.equal(c.actualExecutionCostLamports,null);assert.equal(c.separateTipLamports,null);}
  assert.equal(r.completeExecutionCost,false);assert.equal(r.comparisonCausal,false);assert.equal(r.providerAuthenticated,false);
  assert.equal(r.fillAllowed,false);assert.equal(r.closedTrades,0);assert.equal(r.netRealizedPnl,null);
  assert.equal(f.calls(),7);assert.equal(await readFile(f.path,'utf8'),f.raw);
});
test('requires a completed replay and refuses tampered claims',async t=>{
  const f=await fixture(t),stopped=await fixture(t,true);
  assert.equal(stopped.calls(),1);assert.throws(()=>reportFeeCapSeries(stopped.raw),/RECORD_COUNT/);
  const rows=f.raw.trimEnd().split('\n').map(JSON.parse);
  rows.at(-1).result.completeExecutionCost=true;
  assert.throws(()=>reportFeeCapSeries(rows.map(x=>JSON.stringify(x)).join('\n')+'\n'),/END/);
});
test('actual worker entry still refuses default transport even with a complete diagnostic report',async t=>{
  const f=await fixture(t),report=reportFeeCapSeries(f.raw),directory=join(f.root,'worker');
  await mkdir(directory,{mode:0o700});
  const config={tokenMint:token,entryAmount:'10000000',initialCash:'100000000',intervalMs:60000,maxTicks:1,durationMs:180000};
  await assert.rejects(runPaperWorker({directory,config:{...config,report},clock:()=>1000}),/PUBLIC_COST_EVIDENCE_INCOMPLETE/);
  assert.deepEqual(await readdir(directory),[]);
});
