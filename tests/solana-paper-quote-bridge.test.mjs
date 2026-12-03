import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperAttempt,RULES} from '../scripts/solana-paper-quote-bridge.mjs';
import {evaluateSolanaRoundTrip} from '../scripts/solana-paper-roundtrip.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
const makeQuote=(buy,overrides={})=>{
  const inputMint=buy?sol:token,outputMint=buy?token:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:buy?'fixture-buy':'fixture-sell',router:'metis',gasless:false,
    routePlan:[{bps:10000,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:token,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000,...overrides};
};
const response=body=>new Response(JSON.stringify(body),{status:200});
async function scenario(t,{buy=makeQuote(true),sell=makeQuote(false),exitPool=pool,waitMs=RULES.holdMs}={}) {
  const dir=await mkdtemp(join(tmpdir(),'og-v5-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'journal.jsonl');
  let now=1000;
  const calls=[];
  const records=async()=> (await readFile(path,'utf8')).trimEnd().split('\n').map(JSON.parse);
  const replies=[pool,buy,exitPool,sell];
  const args={path,tokenMint:token,entryAmount:'10000000',initialCash:'20000000',clock:()=>++now,
    wait:async ms=>{assert.equal(ms,RULES.holdMs);now+=waitMs;},
    fetcher:async(url,options)=>{
      const idx=calls.length;calls.push({url,options,at:now});
      if(idx>=4) assert.fail('unexpected fifth request');
      if(idx===3){
        const retained=(await records()).find(r=>r.kind==='DECISION'&&r.side==='BUY');
        assert.equal(retained.state.inventory,'49750000');
        assert.equal(new URL(url).searchParams.get('amount'),retained.state.inventory);
      }
      if(replies[idx] instanceof Error) throw replies[idx];
      return response(replies[idx]);
    }};
  const result=await runPaperAttempt(args);
  return {result,records:await records(),calls,args};
}

test('same entry point closes net inventory, journals both quotes, replays exact ledger',async t=>{
  const {result,records,calls}=await scenario(t);
  assert.equal(result.reason,'CLOSED_SIMULATION');
  assert.equal(result.sourceMode,'INJECTED_FIXTURE_OR_TRANSPORT');
  assert.equal(result.position.closedTrades,1);
  assert.equal(result.position.netRealizedPnl,'929000');
  assert.equal(result.position.cash,'20929000');
  assert.equal(result.position.inventory,'0');
  assert.equal(result.position.networkFeesBase,'16000');
  assert.equal(result.position.maxDrawdown,null);
  assert.equal(result.benchmark,'UNCHANGED_SOL_RESERVE_NOT_FIAT_CASH');
  assert.deepEqual(records.map(r=>r.seq),records.map((_,i)=>i+1));
  const decisions=records.filter(r=>r.kind==='DECISION');
  assert.equal(decisions[0].bridge.costEvidence.feeMint,token);
  assert.equal(decisions[0].bridge.event.tradeFeeIn,'0');
  assert.equal(decisions[1].bridge.event.tradeFeeIn,'99500');
  assert.deepEqual(evaluateSolanaRoundTrip(records[0].config,decisions.map(r=>r.bridge.event)),result.position);
  assert.ok(calls[3].at-calls[1].at>=RULES.holdMs);
  assert.equal(new URL(calls[3].url).searchParams.get('inputMint'),token);
  for(const {url,options} of calls){assert.equal(options.method,'GET');assert.equal(options.credentials,'omit');assert.equal(new URL(url).searchParams.has('taker'),false);}
});
test('missing network fee stops entry instead of treating it as zero',async t=>{
  const r=await scenario(t,{buy:makeQuote(true,{rentFeeLamports:undefined})});
  assert.equal(r.result.reason,'UNKNOWN_OR_INVALID_COST');assert.equal(r.calls.length,2);
  assert.equal(r.result.position.status,'NO_ENTRY');assert.equal(r.result.position.netRealizedPnl,null);
});
test('unavailable exit retains exact open inventory and unknown P&L',async t=>{
  const r=await scenario(t,{sell:new TypeError('fetch failed',{cause:{code:'ENOTFOUND'}})});
  assert.equal(r.result.position.status,'OPEN_UNVALUED');assert.equal(r.result.position.inventory,'49750000');
  assert.equal(r.result.position.closedTrades,0);assert.equal(r.result.position.netRealizedPnl,null);
  assert.equal(r.records.filter(x=>x.kind==='OBSERVATION').at(-1).receipt.failure,'ENOTFOUND');
});
test('insufficient exit pool blocks sell request',async t=>{
  const r=await scenario(t,{exitPool:[]});assert.equal(r.calls.length,3);assert.equal(r.result.reason,'EXIT_POOL_REJECTED');
  assert.equal(r.result.position.inventory,'49750000');
});
test('reused quote ID cannot close the position',async t=>{
  const r=await scenario(t,{sell:makeQuote(false,{requestId:'fixture-buy'})});
  assert.equal(r.result.reason,'REUSED_QUOTE_ID');assert.equal(r.result.position.closedTrades,0);
});
test('size exceeds pool share; no fill',async t=>{
  const r=await scenario(t,{buy:makeQuote(true,{inUsdValue:51})});
  assert.equal(r.result.reason,'POOL_SIZE_OR_USD_UNKNOWN');assert.equal(r.result.position.status,'NO_ENTRY');
});
test('slippage below quote minimum blocks sale',async t=>{
  const r=await scenario(t,{sell:makeQuote(false,{otherAmountThreshold:'10990000'})});
  assert.equal(r.result.reason,'SLIPPAGE_LIMIT');assert.equal(r.result.position.inventory,'49750000');
});
test('early exit is refused even when injected sleep returns early',async t=>{
  const r=await scenario(t,{waitMs:0});assert.equal(r.calls.length,2);assert.equal(r.result.reason,'EXIT_OUTSIDE_FROZEN_WINDOW');
});
test('no overwrite or repeated fetch after same-path retry',async t=>{
  const r=await scenario(t);await assert.rejects(runPaperAttempt(r.args),{code:'EEXIST'});assert.equal(r.calls.length,4);
});
