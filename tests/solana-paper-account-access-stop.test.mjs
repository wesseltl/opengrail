import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperWorker} from '../scripts/solana-paper-worker.mjs';
import {runPaperAccountTick} from '../scripts/solana-paper-sampled-account.mjs';
import {replayPaperJournal} from '../scripts/solana-paper-sampled-replay.mjs';
import {inspectObservation} from '../scripts/solana-public-quote-evidence.mjs';
import {RULES} from '../scripts/solana-paper-sampled-runner.mjs';

const sol='So11111111111111111111111111111111111111112';
const mint='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:mint},quoteToken:{address:sol},liquidity:{usd:20000}}];
const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
function quote(side,overrides={}) {
  const buy=side==='buy',mark=side==='mark';
  const inputMint=buy?sol:mint,outputMint=buy?mint:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':mark?'9000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':mark?'8800000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:side,router:'metis',gasless:false,
    routePlan:[{bps:10000,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:mint,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000,...overrides};
}
const round=()=>[json(pool),json(quote('buy')),json(pool),json(quote('mark')),json(pool),json(quote('sell'))];
async function setup(t,firstReplies,maxTicks=2) {
  const directory=await mkdtemp(join(tmpdir(),'og-account-access-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const config={tokenMint:mint,entryAmount:'10000000',initialCash:'20000000',intervalMs:60000,maxTicks,durationMs:600000};
  const account=join(directory,'account'),path=join(account,'attempt-001.jsonl');
  let now=1000,replies=[...firstReplies],calls=[];
  const clock=()=>++now,wait=async ms=>{now+=ms;};
  const fetcher=async(url,options)=>{
    calls.push({url,method:options.method,credentials:options.credentials});
    if(!replies.length) throw Error('unexpected fixture request');
    return replies.shift();
  };
  const start=()=>runPaperWorker({directory,config,clock,wait,accountWait:wait,fetcher});
  const tick=next=>{replies=[...next];return runPaperAccountTick({directory:account,tokenMint:mint,
    entryAmount:config.entryAmount,initialCash:config.initialCash,clock,wait,fetcher});};
  const read=()=>readFile(path,'utf8');
  return {start,tick,read,path,account,calls};
}
for(const [label,replies,expectedStatus,expectedCalls] of [
  ['DEX 403',[json({error:'fixture forbidden'},403)],403,1],
  ['DEX 401 without body',[new Response(null,{status:401})],401,1],
  ['Jupiter 403',[json(pool),json({error:'fixture forbidden'},403)],403,2]
]) test(`${label} at entry persists across worker stop and later direct account tick`,async t=>{
  const run=await setup(t,replies);
  const first=await run.start();assert.equal(first.reason,'NO_CLOSED_TRADE');
  assert.equal(first.attempted,1);assert.equal(first.lastResult.result.position.status,'NO_ENTRY');
  assert.equal(first.lastResult.result.position.netRealizedPnl,null);
  assert.equal(run.calls.length,expectedCalls);
  const raw=await run.read();assert.equal(replayPaperJournal(raw).status,'VERIFIED_MODEL_RESULT');
  assert.ok(raw.trimEnd().split('\n').map(JSON.parse).some(r=>r.kind==='OBSERVATION'&&r.receipt.httpStatus===expectedStatus));
  const retry=await run.tick(round());
  assert.equal(retry.reason,'PROVIDER_ACCESS_DENIED');assert.equal(retry.status,'BLOCKED');assert.equal(retry.attempts,1);
  assert.equal(run.calls.length,expectedCalls);assert.equal(await run.read(),raw);
  assert.deepEqual(await readdir(run.account),['attempt-001.jsonl']);
});
test('temporary entry failure does not create permanent access refusal',async t=>{
  const run=await setup(t,[json({error:'fixture unavailable'},503)]);
  assert.equal((await run.start()).reason,'NO_CLOSED_TRADE');
  const raw=await run.read();const next=await run.tick(round());
  assert.equal(next.status,'ATTEMPT_RECORDED');assert.equal(next.closedTrades,1);assert.equal(next.netRealizedPnl,'929000');
  assert.equal(run.calls.length,7);assert.equal(await run.read(),raw);
  assert.deepEqual(await readdir(run.account),['attempt-001.jsonl','attempt-002.jsonl']);
});
test('open inventory after denial still takes precedence over access refusal',async t=>{
  const run=await setup(t,[json(pool),json(quote('buy')),json({error:'fixture forbidden'},403)]);
  const first=await run.start();assert.equal(first.reason,'ACCOUNT_STOP');
  assert.equal(first.lastResult.inventory,'49750000');assert.equal(first.lastResult.netRealizedPnl,null);
  const raw=await run.read();const next=await run.tick(round());
  assert.equal(next.reason,'UNRESOLVED_POSITION');assert.equal(run.calls.length,3);assert.equal(await run.read(),raw);
});
test('historical closed v8 journal with a denial stays verifiable but blocks another tick',async t=>{
  // Build historical control flow offline from a transient-mark fixture.
  const run=await setup(t,[json(pool),json(quote('buy')),json({error:'fixture forbidden'},503),json(pool),json(quote('sell'))],1);
  const first=await run.start();assert.equal(first.lastResult.result.position.status,'CLOSED');
  assert.equal(first.reason,'TICK_LIMIT');
  const records=(await run.read()).trimEnd().split('\n').map(JSON.parse);
  const obs=records.find(r=>r.kind==='OBSERVATION'&&r.receipt.httpStatus===503);
  obs.receipt.httpStatus=403;obs.inspection=inspectObservation(obs.request,obs.receipt,RULES);
  records[0].method='solana-paper-sampled-v8';
  const raw=records.map(r=>JSON.stringify(r)).join('\n')+'\n';
  assert.equal(replayPaperJournal(raw).status,'VERIFIED_MODEL_RESULT');
  assert.equal(replayPaperJournal(raw).result.position.status,'CLOSED');
  // Only alter the synthetic temporary fixture, never a real journal.
  await writeFile(run.path,raw);
  const count=run.calls.length;const next=await run.tick(round());
  assert.equal(next.reason,'PROVIDER_ACCESS_DENIED');assert.equal(run.calls.length,count);assert.equal(await run.read(),raw);
});
test('v19 zero signature fee remains rejected without a fill',async t=>{
  const run=await setup(t,[json(pool),json(quote('buy',{signatureFeeLamports:0,prioritizationFeeLamports:0,rentFeeLamports:0}))]);
  const first=await run.start();assert.equal(first.reason,'NO_CLOSED_TRADE');assert.equal(first.lastResult.closedTrades,0);
  const records=(await run.read()).trimEnd().split('\n').map(JSON.parse);
  assert.equal(records.find(r=>r.kind==='OBSERVATION'&&r.request.kind==='QUOTE').inspection.reason,'SIGNATURE_FEE_BELOW_MINIMUM');
  assert.equal(first.lastResult.result.position.netRealizedPnl,null);assert.equal(run.calls.length,2);
});
