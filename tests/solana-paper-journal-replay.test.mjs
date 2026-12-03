import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperAttempt,RULES} from '../scripts/solana-paper-quote-bridge.mjs';
import {replayPaperJournal} from '../scripts/solana-paper-journal-replay.mjs';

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
const encode=records=>records.map(r=>JSON.stringify(r)+'\n').join('');
async function scenario(t,{buy=quote(true),sell=quote(false),exitPool=pool,waitMs=RULES.holdMs}={}) {
  const dir=await mkdtemp(join(tmpdir(),'og-v6-')); t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'journal.jsonl');
  let now=1000,requests=0;
  const replies=[pool,buy,exitPool,sell];
  const result=await runPaperAttempt({path,tokenMint:token,entryAmount:'10000000',initialCash:'20000000',
    clock:()=>++now,wait:async()=>{now+=waitMs;},fetcher:async(url,options)=>{
      assert.equal(options.method,'GET');assert.equal(new URL(url).searchParams.has('taker'),false);
      assert.ok(requests<4);const body=replies[requests++];
      if(body instanceof Error) throw body;
      return new Response(JSON.stringify(body),{status:200});
    }});
  const raw=await readFile(path,'utf8');
  return {result,raw,records:raw.trimEnd().split('\n').map(JSON.parse),requests};
}
test('closed runner result is independently recalculated from retained raw quotes',async t=>{
  const {result,raw,requests}=await scenario(t);const replay=replayPaperJournal(raw);
  assert.equal(requests,4);assert.equal(replay.status,'VERIFIED_MODEL_RESULT');
  assert.deepEqual(replay.result,result);assert.equal(replay.result.position.netRealizedPnl,'929000');
  assert.equal(replay.resumeAllowed,false);
});
test('all proper prefixes remain incomplete and never return terminal P&L',async t=>{
  const {records}=await scenario(t);
  for(let n=0;n<records.length;n++){
    const replay=replayPaperJournal(encode(records.slice(0,n)));
    assert.equal(replay.status,'INCOMPLETE',`prefix ${n}`);assert.equal(replay.result,null);assert.equal(replay.resumeAllowed,false);
    assert.equal(replay.verifiedRecords,n);
  }
  const n=records.findIndex(r=>r.kind==='DECISION'&&r.side==='BUY')+1;
  const replay=replayPaperJournal(encode(records.slice(0,n))+'{"seq":');
  assert.equal(replay.status,'INCOMPLETE');assert.equal(replay.tornTail,true);
  assert.equal(replay.lastVerifiedPosition.inventory,'49750000');
});
test('rejects altered raw quote even if saved modelled fill is unchanged',async t=>{
  const {records}=await scenario(t);const r=records.find(r=>r.kind==='OBSERVATION'&&r.request.kind==='QUOTE');
  const body=JSON.parse(r.receipt.body);body.outAmount='99999999';r.receipt.body=JSON.stringify(body);
  assert.equal(replayPaperJournal(encode(records)).status,'INVALID');
});
test('rejects forged end balance and appended or reordered records',async t=>{
  const {records,raw}=await scenario(t);
  assert.equal(replayPaperJournal(raw+'{}\n').status,'INVALID');
  assert.equal(replayPaperJournal(raw+'partial').status,'INVALID');
  const swapped=structuredClone(records);[swapped[1],swapped[2]]=[swapped[2],swapped[1]];
  assert.equal(replayPaperJournal(encode(swapped)).status,'INVALID');
  records.at(-1).result.position.cash='999999999';assert.equal(replayPaperJournal(encode(records)).status,'INVALID');
});
test('rejects altered decision timestamp or exit timing',async t=>{
  const {records}=await scenario(t);
  const altered=structuredClone(records);altered.find(r=>r.kind==='DECISION').decisionAt+=20000;
  assert.equal(replayPaperJournal(encode(altered)).status,'INVALID');
  records.find(r=>r.kind==='EXIT_INTENT').at=1001;assert.equal(replayPaperJournal(encode(records)).status,'INVALID');
});
test('failed exit stays open and can be verified without inventing a sale',async t=>{
  const {raw,result}=await scenario(t,{sell:new TypeError('fetch failed',{cause:{code:'ENOTFOUND'}})});
  const replay=replayPaperJournal(raw);assert.equal(replay.status,'VERIFIED_MODEL_RESULT');
  assert.deepEqual(replay.result,result);assert.equal(result.position.inventory,'49750000');assert.equal(result.position.netRealizedPnl,null);
});
test('early exit, missing fee, and reused quote ID reproduce their actual terminal reasons',async t=>{
  for(const [options,reason] of [[{waitMs:0},'EXIT_OUTSIDE_FROZEN_WINDOW'],[{buy:quote(true,{rentFeeLamports:undefined})},'UNKNOWN_OR_INVALID_COST'],[{sell:quote(false,{requestId:'fixture-buy'})},'REUSED_QUOTE_ID']]){
    const {raw,result}=await scenario(t,options);const replay=replayPaperJournal(raw);
    assert.equal(replay.status,'VERIFIED_MODEL_RESULT');assert.equal(replay.result.reason,reason);assert.deepEqual(replay.result,result);
  }
});
test('rejects missing records, oversize text and incompatible method',async t=>{
  const {records}=await scenario(t);records.splice(2,1);assert.equal(replayPaperJournal(encode(records)).status,'INVALID');
  assert.equal(replayPaperJournal('x'.repeat(8*1024*1024+1)).status,'INVALID');
  const start={...records[0],method:'solana-paper-quote-bridge-v5'};
  assert.equal(replayPaperJournal(encode([start])).status,'INVALID');
});
