import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperAttempt} from '../scripts/solana-paper-sampled-runner.mjs';
import {replayPaperJournal} from '../scripts/solana-paper-sampled-replay.mjs';
import {runPaperAttempt as runLegacyAttempt} from '../scripts/solana-paper-quote-bridge.mjs';
import {replayPaperJournal as replayLegacyJournal} from '../scripts/solana-paper-journal-replay.mjs';
import {fetchReceipt} from '../scripts/solana-paper-evidence-runner.mjs';
import {publicRequest} from '../scripts/solana-public-quote-evidence.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
function quote(side) {
  const buy=side==='buy',mark=side==='mark';
  const inputMint=buy?sol:token,outputMint=buy?token:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':mark?'9000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':mark?'8800000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:`fixture-${side}`,router:'metis',gasless:false,
    routePlan:[{bps:10000,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:token,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000};
}
const replies=()=>[pool,quote('buy'),pool,quote('mark'),pool,quote('sell')];
async function attempt(t,{agedIndex=-1,age='60'}={}) {
  const directory=await mkdtemp(join(tmpdir(),'og-cache-fixture-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'attempt.jsonl');
  let now=1000,calls=0;
  const bodies=replies();
  const result=await runPaperAttempt({path,tokenMint:token,entryAmount:'10000000',initialCash:'20000000',
    clock:()=>++now,wait:async ms=>{now+=ms;},fetcher:async(url,options)=>{
      assert.equal(options.cache,'no-store');
      assert.equal(options.method,'GET');
      assert.equal(new URL(url).searchParams.has('taker'),false);
      assert.ok(calls<bodies.length);
      const index=calls++;
      if(index===3||index===5) assert.equal(new URL(url).searchParams.get('amount'),'49750000');
      return new Response(JSON.stringify(bodies[index]),{status:200,headers:index===agedIndex?{Age:age}:{}});
    }});
  const raw=await readFile(path,'utf8');
  const records=raw.trimEnd().split('\n').map(JSON.parse);
  const replay=replayPaperJournal(raw);
  assert.equal(replay.status,'VERIFIED_MODEL_RESULT');
  assert.deepEqual(replay.result,result);
  return {result,records,calls};
}
test('no-store roundtrip preserves expected model result, including explicit Age zero',async t=>{
  const {result,calls}=await attempt(t,{agedIndex:1,age:'0'});
  assert.equal(calls,6);assert.equal(result.position.closedTrades,1);
  assert.equal(result.position.netRealizedPnl,'929000');
});
test('cached pool never admits a buy and retains HTTP Age',async t=>{
  const {result,records,calls}=await attempt(t,{agedIndex:0});
  assert.equal(calls,1);assert.equal(result.position.status,'NO_ENTRY');
  assert.equal(records[2].receipt.failure,'HTTP_CACHE_AGE');
  assert.equal(records[2].receipt.cacheAgeSeconds,60);assert.equal(records[2].receipt.body,'');
});
test('cached buy never fills; malformed age fails closed',async t=>{
  const {result,records,calls}=await attempt(t,{agedIndex:1,age:'not-an-age'});
  assert.equal(calls,2);assert.equal(result.position.status,'NO_ENTRY');
  assert.equal(records[4].receipt.cacheAgeSeconds,null);
  assert.equal(records[4].receipt.failure,'HTTP_CACHE_AGE');
});
test('cached sale keeps inventory and unknown P&L, and tampered age fails replay',async t=>{
  const {result,records,calls}=await attempt(t,{agedIndex:5});
  assert.equal(calls,6);assert.equal(result.position.status,'OPEN_UNVALUED');
  assert.equal(result.position.inventory,'49750000');assert.equal(result.position.netRealizedPnl,null);
  const cached=records.find(r=>r.receipt?.failure==='HTTP_CACHE_AGE');
  cached.receipt.cacheAgeSeconds=0;
  const replay=replayPaperJournal(records.map(r=>JSON.stringify(r)+'\n').join(''));
  assert.equal(replay.status,'INVALID');assert.equal(replay.reason,'CACHE_AGE_SCHEMA');
});
test('partial body timeout is retained as TIMEOUT, never a partial quote',async t=>{
  const keepAlive=setTimeout(()=>{},1000);t.after(()=>clearTimeout(keepAlive));
  const request=publicRequest('POOL',{mint:token});
  const receipt=await fetchReceipt(request,{timeoutMs:25,fetcher:async(_url,{signal})=>{
    const body=new ReadableStream({start(controller){
      controller.enqueue(new TextEncoder().encode('['));
      signal.addEventListener('abort',()=>controller.error(new DOMException('aborted','AbortError')),{once:true});
    }});
    return new Response(body,{status:200});
  }});
  assert.equal(receipt.httpStatus,200);assert.equal(receipt.failure,'TIMEOUT');assert.equal(receipt.body,'');
});
test('legacy bridge rejection remains replayable without changing existing journal schema',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'og-legacy-cache-fixture-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'attempt.jsonl');
  let now=1000,calls=0;
  const result=await runLegacyAttempt({path,tokenMint:token,entryAmount:'10000000',initialCash:'20000000',
    clock:()=>++now,wait:async ms=>{now+=ms;},fetcher:async()=>{
      calls++;return new Response(JSON.stringify(pool),{status:200,headers:{Age:'5'}});
    }});
  assert.equal(calls,1);assert.equal(result.position.status,'NO_ENTRY');
  const replay=replayLegacyJournal(await readFile(path,'utf8'));
  assert.equal(replay.status,'VERIFIED_MODEL_RESULT');assert.deepEqual(replay.result,result);
});
