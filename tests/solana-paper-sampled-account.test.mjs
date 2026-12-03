import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,rm,rmdir,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperAccountTick} from '../scripts/solana-paper-sampled-account.mjs';
import {replayPaperJournal} from '../scripts/solana-paper-sampled-replay.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
function quote(buy,overrides={}) {
  const inputMint=buy?sol:token,outputMint=buy?token:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:buy?'fixture-buy':'fixture-sell',router:'metis',gasless:false,
    routePlan:[{bps:10000,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:token,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000,...overrides};
}
const markQuote=(overrides={})=>{
  const q=quote(false,{requestId:'fixture-mark',outAmount:'9000000',otherAmountThreshold:'8800000',...overrides});
  q.routePlan[0].swapInfo.outAmount=q.outAmount;return q;
};
async function setup(t) {
  const directory=await mkdtemp(join(tmpdir(),'og-v7-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  let now=1000,requests=0;
  const run=({replies=[pool,quote(true),pool,markQuote(),pool,quote(false)],...overrides}={})=>{
    let index=0;
    return runPaperAccountTick({directory,tokenMint:token,entryAmount:'10000000',initialCash:'20000000',
      clock:()=>++now,wait:async ms=>{now+=ms;},fetcher:async(url,options)=>{
        requests++;assert.equal(options.method,'GET');assert.equal(new URL(url).searchParams.has('taker'),false);
        assert.ok(index<replies.length);const body=replies[index++];
        if(new URL(url).searchParams.get('inputMint')===token) assert.equal(new URL(url).searchParams.get('amount'),'49750000');
        if(body instanceof Error) throw body;
        return new Response(JSON.stringify(body),{status:200});
      },...overrides});
  };
  return {directory,run,requests:()=>requests};
}
test('same account entry point retains adverse mark without selling; final fill is independent',async t=>{
  const {run,directory,requests}=await setup(t);
  const a=await run();assert.equal(a.status,'ATTEMPT_RECORDED');assert.equal(a.cash,'20929000');
  assert.equal(a.closedTrades,1);assert.equal(a.expectedMarks,1);assert.equal(a.acceptedMarks,1);
  assert.equal(a.sampledMaxDrawdownBps,531);assert.equal(a.maxDrawdown,null);
  assert.equal(a.result.position.networkFeesBase,'16000');
  assert.equal(a.result.position.audit[1].status,'VALUED_NOT_FILLED');assert.equal(requests(),6);
  const raw=await readFile(join(directory,'attempt-001.jsonl'),'utf8');
  assert.deepEqual(replayPaperJournal(raw).result,a.result);
  const b=await run();assert.equal(b.cash,'21858000');assert.equal(b.closedTrades,2);
  assert.equal(b.expectedMarks,2);assert.equal(b.acceptedMarks,2);assert.equal(b.markCoverage,'SAMPLED_ONLY');
  assert.equal(b.sampledMaxDrawdownBps,531);assert.equal(requests(),12);
});
test('failed mark preserves missing coverage while separate executable exit can close',async t=>{
  const {run}=await setup(t);
  const a=await run({replies:[pool,quote(true),pool,new TypeError('fetch failed',{cause:{code:'ENOTFOUND'}}),pool,quote(false)]});
  assert.equal(a.closedTrades,1);assert.equal(a.acceptedMarks,0);assert.equal(a.expectedMarks,1);
  assert.equal(a.sampledMaxDrawdownBps,null);assert.equal(a.markCoverage,'INCOMPLETE');
  assert.equal(a.result.mark.reason,'EVIDENCE_REJECTED');
  const b=await run();assert.equal(b.acceptedMarks,1);assert.equal(b.expectedMarks,2);assert.equal(b.markCoverage,'INCOMPLETE');
});
test('reused mark quote cannot become an exit fill; inventory quarantines later entry',async t=>{
  const {run,requests}=await setup(t);
  const a=await run({replies:[pool,quote(true),pool,markQuote(),pool,quote(false,{requestId:'fixture-mark'})]});
  assert.equal(a.status,'POSITION_QUARANTINED');assert.equal(a.inventory,'49750000');
  assert.equal(a.result.reason,'REUSED_QUOTE_ID');assert.equal(a.netRealizedPnl,null);
  assert.equal((await run()).reason,'UNRESOLVED_POSITION');assert.equal(requests(),6);
});
test('missing mark and forged mark outcome are not silently accepted on replay',async t=>{
  const {run,directory}=await setup(t);await run();
  const raw=await readFile(join(directory,'attempt-001.jsonl'),'utf8');
  const records=raw.trimEnd().split('\n').map(JSON.parse);
  const encode=xs=>xs.map((r,i)=>JSON.stringify({...r,seq:i+1})+'\n').join('');
  const n=records.findIndex(r=>r.kind==='MARK_OUTCOME');
  assert.equal(replayPaperJournal(encode(records.slice(0,n))).status,'INCOMPLETE');
  assert.equal(replayPaperJournal(encode(records.filter(r=>r.kind!=='MARK_OUTCOME'))).status,'INVALID');
  records[n].mark={status:'MISSING_MARK',reason:'fake'};
  assert.equal(replayPaperJournal(encode(records)).status,'INVALID');
});
test('late mark is retained as missed, no immediate fake quote, exit still uses its own quote',async t=>{
  const {run,requests}=await setup(t);let now=1000,waits=0;
  const a=await run({replies:[pool,quote(true),pool,quote(false)],clock:()=>++now,
    wait:async ms=>{now+=ms+(waits++===0?6000:0);}});
  assert.equal(a.closedTrades,1);assert.equal(a.result.mark.reason,'MARK_OUTSIDE_FROZEN_WINDOW');
  assert.equal(a.acceptedMarks,0);assert.equal(requests(),4);
});
test('no entry requires no mark and preserves no-trade evidence',async t=>{
  const {run,requests}=await setup(t);const a=await run({replies:[[]]});
  assert.equal(a.expectedMarks,0);assert.equal(a.acceptedMarks,0);assert.equal(a.markCoverage,'NO_OPENED_TRADES');assert.equal(requests(),1);
});
test('account drawdown carries a prior mark peak across attempts and reports net loss',async t=>{
  const {run}=await setup(t);
  const a=await run({replies:[pool,quote(true),pool,markQuote({outAmount:'14000000',otherAmountThreshold:'13800000'}),pool,quote(false)]});
  assert.equal(a.cash,'20929000');
  assert.equal(a.result.position.equitySamples[1].equity,'23914000');
  const loss=quote(false,{outAmount:'8000000',otherAmountThreshold:'7800000'});
  loss.routePlan[0].swapInfo.outAmount=loss.outAmount;
  const b=await run({replies:[pool,quote(true),pool,markQuote(),pool,loss]});
  assert.equal(b.closedTrades,2);assert.equal(b.cash,'18873000');
  assert.equal(b.netRealizedPnl,'-1127000');assert.equal(b.cashBenchmarkPnl,'0');
  assert.equal(b.sampledMaxDrawdownBps,2108);assert.equal(b.maxDrawdown,null);
});
