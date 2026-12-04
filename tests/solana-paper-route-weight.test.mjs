import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperAttempt} from '../scripts/solana-paper-sampled-runner.mjs';
import {replayPaperJournal} from '../scripts/solana-paper-sampled-replay.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
function quote(side,weights={bps:10000,percent:100}) {
  const buy=side==='buy',mark=side==='mark';
  const inputMint=buy?sol:token,outputMint=buy?token:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':mark?'9000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':mark?'8800000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:side,router:'metis',gasless:false,
    routePlan:[{...weights,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:token,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000};
}
async function attempt(t,replies) {
  const directory=await mkdtemp(join(tmpdir(),'og-route-weight-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'attempt.jsonl');
  let now=1000,requests=0;
  const result=await runPaperAttempt({path,tokenMint:token,entryAmount:'10000000',initialCash:'20000000',
    clock:()=>++now,wait:async ms=>{now+=ms;},fetcher:async(url,opts)=>{
      assert.equal(opts.method,'GET');assert.equal(new URL(url).searchParams.has('taker'),false);
      if(new URL(url).searchParams.get('inputMint')===token) assert.equal(new URL(url).searchParams.get('amount'),'49750000');
      const body=replies[requests++];assert.ok(body);return new Response(JSON.stringify(body),{status:200});
    }});
  const raw=await readFile(path,'utf8');
  const records=raw.trimEnd().split('\n').map(JSON.parse);
  assert.deepEqual(replayPaperJournal(raw).result,result);
  return {result,records,requests};
}
const replies=(buy=quote('buy'),mark=quote('mark'),sell=quote('sell'))=>[pool,buy,pool,mark,pool,sell];
const rejection=records=>records.find(r=>r.kind==='OBSERVATION'&&r.inspection.reason==='DIRECT_ROUTE_WEIGHT');
test('consistent full allocation keeps the roundtrip and exact net inventory unchanged',async t=>{
  const {result,requests}=await attempt(t,replies());
  assert.equal(result.position.status,'CLOSED');assert.equal(result.position.netRealizedPnl,'929000');assert.equal(requests,6);
});
test('conflicting buy allocation cannot open a position',async t=>{
  const {result,records,requests}=await attempt(t,replies(quote('buy',{bps:10000,percent:50})));
  assert.equal(result.position.status,'NO_ENTRY');assert.equal(result.position.cash,'20000000');assert.equal(requests,2);
  assert.ok(rejection(records));
});
test('conflicting exit allocation retains the exact position and unknown P&L',async t=>{
  const {result,records}=await attempt(t,replies(undefined,undefined,quote('sell',{bps:5000,percent:100})));
  assert.equal(result.position.status,'OPEN_UNVALUED');assert.equal(result.position.inventory,'49750000');
  assert.equal(result.position.netRealizedPnl,null);assert.equal(result.position.closedTrades,0);assert.ok(rejection(records));
});
test('conflicting mark is missing rather than a fictitious liquidation value',async t=>{
  const {result,records}=await attempt(t,replies(undefined,quote('mark',{bps:10000,percent:0})));
  assert.equal(result.mark.status,'MISSING_MARK');assert.equal(result.position.acceptedMarks,0);
  assert.equal(result.position.sampledMaxDrawdownBps,null);assert.equal(result.position.status,'CLOSED');assert.ok(rejection(records));
});
test('legacy single full allocation field remains accepted',async t=>{
  const {result}=await attempt(t,replies(quote('buy',{bps:10000}),quote('mark',{percent:100})));
  assert.equal(result.position.netRealizedPnl,'929000');
});
test('malformed explicit allocation is not treated as an omitted legacy field',async t=>{
  const {result,records}=await attempt(t,replies(quote('buy',{bps:10000,percent:null})));
  assert.equal(result.position.status,'NO_ENTRY');assert.ok(rejection(records));
});
