import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperAttempt} from '../scripts/solana-paper-sampled-runner.mjs';
import {replayPaperJournal} from '../scripts/solana-paper-sampled-replay.mjs';
import {publicRequest} from '../scripts/solana-public-quote-evidence.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const max='18446744073709551615',overflow='18446744073709551616';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
function quote(side,output) {
  const buy=side==='buy',mark=side==='mark';
  const inputMint=buy?sol:token,outputMint=buy?token:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=output??(buy?'50000000':mark?'9000000':'11000000');
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':mark?'8800000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:side,router:'metis',gasless:false,
    routePlan:[{bps:10000,percent:100,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:token,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000};
}
async function attempt(t,replies) {
  const directory=await mkdtemp(join(tmpdir(),'og-atomic-range-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'attempt.jsonl');
  let now=1000,requests=0;
  const result=await runPaperAttempt({path,tokenMint:token,entryAmount:'10000000',initialCash:'20000000',
    clock:()=>++now,wait:async ms=>{now+=ms;},fetcher:async(url,opts)=>{
      assert.equal(opts.method,'GET');assert.equal(new URL(url).searchParams.has('taker'),false);
      const body=replies[requests++];assert.ok(body);return new Response(JSON.stringify(body),{status:200});
    }});
  const raw=await readFile(path,'utf8');
  const records=raw.trimEnd().split('\n').map(JSON.parse);
  const replay=replayPaperJournal(raw);
  assert.equal(replay.status,'VERIFIED_MODEL_RESULT');assert.deepEqual(replay.result,result);
  return {result,records,requests};
}
const replies=(buy=quote('buy'),mark=quote('mark'),sell=quote('sell'))=>[pool,buy,pool,mark,pool,sell];
const observation=(records,reason)=>records.find(r=>r.kind==='OBSERVATION'&&r.inspection.reason===reason);
test('valid roundtrip retains exact net result',async t=>{
  const {result,records,requests}=await attempt(t,replies());
  assert.equal(result.position.netRealizedPnl,'929000');assert.equal(result.position.closedTrades,1);assert.equal(requests,6);
  for(const r of records.filter(r=>r.kind==='REQUEST'&&r.request.inputMint===token)) assert.equal(r.request.amount,'49750000');
});
test('u64 boundary is exact, oversized request is not admitted',()=>{
  const make=amount=>publicRequest('QUOTE',{inputMint:sol,outputMint:token,amount});
  assert.equal(make(max).amount,max);assert.throws(()=>make(overflow),{message:'REQUEST'});
});
test('oversized buy output does not create inventory',async t=>{
  const {result,records,requests}=await attempt(t,[pool,quote('buy',overflow),[],[]]);
  assert.equal(result.position.status,'NO_ENTRY');assert.equal(result.position.inventory,'0');assert.equal(result.position.cash,'20000000');assert.equal(requests,2);
  assert.equal(JSON.parse(observation(records,'NO_ROUTE_OR_AMOUNT').receipt.body).outAmount,overflow);
});
test('oversized sell output cannot create fictitious SOL profit',async t=>{
  const {result,records}=await attempt(t,replies(undefined,undefined,quote('sell',overflow)));
  assert.equal(result.position.status,'OPEN_UNVALUED');assert.equal(result.position.inventory,'49750000');
  assert.equal(result.position.netRealizedPnl,null);assert.equal(result.position.closedTrades,0);
  assert.equal(JSON.parse(observation(records,'NO_ROUTE_OR_AMOUNT').receipt.body).outAmount,overflow);
});
test('oversized mark output cannot create fictitious equity',async t=>{
  const {result,records}=await attempt(t,replies(undefined,quote('mark',overflow)));
  assert.equal(result.mark.status,'MISSING_MARK');assert.equal(result.position.acceptedMarks,0);
  assert.equal(result.position.sampledMaxDrawdownBps,null);assert.equal(result.position.netRealizedPnl,'929000');
  assert.ok(observation(records,'NO_ROUTE_OR_AMOUNT'));
});
test('oversized direct leg amount is rejected even when top-level output is normal',async t=>{
  const sell=quote('sell');sell.routePlan[0].swapInfo.outAmount=overflow;
  const {result,records}=await attempt(t,replies(undefined,undefined,sell));
  assert.equal(result.position.status,'OPEN_UNVALUED');assert.equal(result.position.netRealizedPnl,null);
  assert.ok(observation(records,'DIRECT_ROUTE_AMOUNT'));
});
test('oversized reported platform fee is not accepted as cost evidence',async t=>{
  const buy=quote('buy');buy.platformFee={amount:overflow,feeMint:token,feeBps:20};
  const {result,records}=await attempt(t,replies(buy));
  assert.equal(result.position.status,'NO_ENTRY');assert.equal(result.position.cash,'20000000');
  assert.ok(observation(records,'PLATFORM_FEE_AMOUNT'));
});
