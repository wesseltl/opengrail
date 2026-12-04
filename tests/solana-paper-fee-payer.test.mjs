import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperAttempt} from '../scripts/solana-paper-sampled-runner.mjs';
import {replayPaperJournal} from '../scripts/solana-paper-sampled-replay.mjs';
import {feeScenario} from '../scripts/solana-paper-fee-scenario.mjs';

const sol='So11111111111111111111111111111111111111112';
const mint='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const payer='11111111111111111111111111111114';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:mint},quoteToken:{address:sol},liquidity:{usd:20000}}];
function quote(side) {
  const buy=side==='buy',mark=side==='mark';
  const inputMint=buy?sol:mint,outputMint=buy?mint:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':mark?'9000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':mark?'8800000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:side,router:'metis',gasless:false,
    routePlan:[{bps:10000,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:mint,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000};
}
async function attempt(t,mutate=(q)=>q,poolStatus=200) {
  const dir=await mkdtemp(join(tmpdir(),'og-fee-payer-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'journal.jsonl');let now=1000,pools=0,quotes=0;
  const result=await runPaperAttempt({path,tokenMint:mint,entryAmount:'10000000',initialCash:'20000000',
    clock:()=>++now,wait:async ms=>{now+=ms;},fetcher:async(url,opts)=>{
      const u=new URL(url);assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');
      assert.equal(u.searchParams.has('taker'),false);assert.equal(u.searchParams.has('payer'),false);
      if(u.hostname==='api.dexscreener.com') {pools++;return new Response(JSON.stringify(poolStatus===200?pool:{error:'fixture forbidden'}),{status:poolStatus});}
      assert.equal(u.hostname,'api.jup.ag');quotes++;
      const side=u.searchParams.get('inputMint')===sol?'buy':pools===2?'mark':'sell';
      assert.equal(u.searchParams.get('amount'),side==='buy'?'10000000':'49750000');
      return new Response(JSON.stringify(mutate(quote(side),side)),{status:200});
    }});
  const raw=await readFile(path,'utf8'),records=raw.trimEnd().split('\n').map(JSON.parse);
  const replay=replayPaperJournal(raw);assert.equal(replay.status,'VERIFIED_MODEL_RESULT');
  assert.deepEqual(replay.result,result);
  assert.deepEqual(records.at(-1).result,result);
  return {result,records,pools,quotes};
}
function refused(records,side,field,value) {
  const obs=records.find(r=>r.kind==='OBSERVATION'&&r.inspection.reason==='UNBOUND_FEE_PAYER');
  assert.ok(obs);assert.equal(JSON.parse(obs.receipt.body).requestId,side);
  assert.deepEqual(JSON.parse(obs.receipt.body)[field],value);
  assert.equal(obs.inspection.evidence.rawBody,obs.receipt.body);assert.equal(obs.inspection.fillAllowed,false);
  assert.equal(feeScenario(obs),null);
}
test('no explicit payer or null payer metadata preserves the synthetic net-cost ledger',async t=>{
  for(const mutate of [q=>q,q=>({...q,signatureFeePayer:null,prioritizationFeePayer:null,rentFeePayer:null})]) {
    const {result,quotes}=await attempt(t,mutate);assert.equal(quotes,3);
    assert.equal(result.position.closedTrades,1);assert.equal(result.position.netRealizedPnl,'929000');
    assert.equal(result.position.networkFeesBase,'16000');
  }
});
test('named signature payer without a taker cannot produce a buy',async t=>{
  const {result,records,quotes}=await attempt(t,(q,side)=>side==='buy'?{...q,signatureFeePayer:payer}:q);
  assert.equal(result.position.status,'NO_ENTRY');assert.equal(quotes,1);assert.equal(result.position.cash,'20000000');
  refused(records,'buy','signatureFeePayer',payer);
});
test('named priority payer cannot produce an equity sample',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='mark'?{...q,prioritizationFeePayer:payer}:q);
  assert.equal(result.mark.status,'MISSING_MARK');assert.equal(result.position.acceptedMarks,0);
  assert.equal(result.position.sampledMaxDrawdownBps,null);assert.equal(result.position.netRealizedPnl,'929000');
  refused(records,'mark','prioritizationFeePayer',payer);
});
test('named rent payer cannot close a position',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='sell'?{...q,rentFeePayer:payer}:q);
  assert.equal(result.position.status,'OPEN_UNVALUED');assert.equal(result.position.inventory,'49750000');
  assert.equal(result.position.closedTrades,0);assert.equal(result.position.netRealizedPnl,null);
  refused(records,'sell','rentFeePayer',payer);
});
test('malformed explicit payer values are not interpreted as absent',async t=>{
  for(const value of ['',false,0,{}]) {
    const {result,records}=await attempt(t,q=>({...q,signatureFeePayer:value}));
    assert.equal(result.position.status,'NO_ENTRY');refused(records,'buy','signatureFeePayer',value);
  }
});
test('v19 zero signature fee refusal and DEX 403 remain fail-closed',async t=>{
  const a=await attempt(t,q=>({...q,signatureFeeLamports:0,prioritizationFeeLamports:0,rentFeeLamports:0}));
  assert.equal(a.result.position.status,'NO_ENTRY');assert.equal(a.records[4].inspection.reason,'SIGNATURE_FEE_BELOW_MINIMUM');
  const scenario=feeScenario(a.records[4]);assert.equal(scenario.totalScenarioLamports,'3126880');
  assert.equal(scenario.fillAllowed,false);assert.equal(scenario.netRealizedPnl,null);
  const b=await attempt(t,q=>q,403);assert.equal(b.pools,1);assert.equal(b.quotes,0);
  assert.equal(b.result.reason,'ENTRY_POOL_REJECTED');assert.equal(b.result.position.netRealizedPnl,null);
  assert.equal(b.records[2].receipt.httpStatus,403);
});
