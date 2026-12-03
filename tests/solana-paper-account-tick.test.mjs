import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,rm,rmdir,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperAccountTick} from '../scripts/solana-paper-account-tick.mjs';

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
async function setup(t) {
  const directory=await mkdtemp(join(tmpdir(),'og-v7-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  let now=1000,requests=0;
  const run=({replies=[pool,quote(true),pool,quote(false)],...overrides}={})=>{
    let index=0;
    return runPaperAccountTick({directory,tokenMint:token,entryAmount:'10000000',initialCash:'20000000',
      clock:()=>++now,wait:async ms=>{now+=ms;},fetcher:async(url,options)=>{
        requests++;assert.equal(options.method,'GET');assert.equal(new URL(url).searchParams.has('taker'),false);
        assert.ok(index<replies.length);const body=replies[index++];
        if(body instanceof Error) throw body;
        return new Response(JSON.stringify(body),{status:200});
      },...overrides});
  };
  return {directory,run,requests:()=>requests};
}
test('two closed attempts compound the same retained cash without resetting the benchmark',async t=>{
  const {run,directory,requests}=await setup(t);
  const first=await run();assert.equal(first.cash,'20929000');
  const original=await readFile(join(directory,'attempt-001.jsonl'),'utf8');
  const second=await run();assert.equal(second.status,'ATTEMPT_RECORDED');
  assert.equal(second.result.position.initialCash,first.cash);assert.equal(second.cash,'21858000');
  assert.equal(second.netRealizedPnl,'1858000');assert.equal(second.closedTrades,2);
  assert.equal(second.cashBenchmarkPnl,'0');assert.equal(second.maxDrawdown,null);assert.ok(second.elapsedMs>=60000);
  assert.equal(requests(),8);assert.equal(await readFile(join(directory,'attempt-001.jsonl'),'utf8'),original);
});
test('unexecutable exit quarantines open inventory and blocks another entry without fetching',async t=>{
  const {run,requests}=await setup(t);
  const first=await run({replies:[pool,quote(true),pool,new TypeError('fetch failed',{cause:{code:'ENOTFOUND'}})]});
  assert.equal(first.status,'POSITION_QUARANTINED');assert.equal(first.inventory,'49750000');assert.equal(first.netRealizedPnl,null);
  assert.equal((await run()).reason,'UNRESOLVED_POSITION');assert.equal(requests(),4);
});
test('competing tick cannot start while first attempt is waiting for its exit',async t=>{
  const {run,requests}=await setup(t);let enter,resume;
  const waiting=new Promise(r=>{enter=r;});const release=new Promise(r=>{resume=r;});
  let now=1000;
  const first=run({clock:()=>++now,wait:async ms=>{enter();await release;now+=ms;}});
  await waiting;
  try {assert.equal((await run()).reason,'LOCK_PRESENT');assert.equal(requests(),2);}
  finally {resume();}
  assert.equal((await first).status,'ATTEMPT_RECORDED');assert.equal(requests(),4);
});
test('interruption after buy retains lock and incomplete journal; even without lock no new attempt',async t=>{
  const {run,directory,requests}=await setup(t);
  await assert.rejects(run({wait:async()=>{throw Error('fixture interruption');}}),/fixture interruption/);
  assert.equal((await run()).reason,'LOCK_PRESENT');assert.equal(requests(),2);
  // Simulate manual removal only in this synthetic directory: incomplete journal still blocks.
  await rmdir(join(directory,'.paper-lock'));
  assert.equal((await run()).reason,'UNVERIFIED_JOURNAL');assert.equal(requests(),2);
});
test('rejected entry remains in chain and does not change virtual cash',async t=>{
  const {run,requests}=await setup(t);
  const first=await run({replies:[[]]});assert.equal(first.closedTrades,0);assert.equal(first.cash,'20000000');
  const second=await run();assert.equal(second.attempts,2);assert.equal(second.closedTrades,1);assert.equal(requests(),5);
});
test('changed configuration, mode, regressed clock and corrupted journal block before network',async t=>{
  const {run,directory,requests}=await setup(t);await run();
  assert.equal((await run({initialCash:'21000000'})).reason,'ACCOUNT_CHAIN_MISMATCH');
  assert.equal((await run({entryAmount:'9000000'})).reason,'ACCOUNT_CHAIN_MISMATCH');
  assert.equal((await run({clock:()=>1})).reason,'CLOCK_REGRESSION');
  assert.equal((await runPaperAccountTick({directory,tokenMint:token,entryAmount:'10000000',initialCash:'20000000'})).reason,'ACCOUNT_CHAIN_MISMATCH');
  const path=join(directory,'attempt-001.jsonl');await writeFile(path,(await readFile(path,'utf8'))+'{}\n');
  assert.equal((await run()).reason,'UNVERIFIED_JOURNAL');assert.equal(requests(),4);
});
test('bounded attempts stop rather than roll over or delete negative evidence',async t=>{
  const {run,directory,requests}=await setup(t);
  for(let i=0;i<32;i++) assert.equal((await run({replies:[[]]})).attempts,i+1);
  assert.equal((await run()).reason,'ATTEMPT_LIMIT');assert.equal(requests(),32);
  assert.equal((await readdir(directory)).length,32);
});
test('rejects symlink journal and unexpected account layout',async t=>{
  const {run,directory,requests}=await setup(t);const path=join(directory,'attempt-001.jsonl');
  await symlink('missing',path);assert.equal((await run()).reason,'UNREADABLE_JOURNAL');
  await writeFile(join(directory,'unrelated'),'fixture');assert.equal((await run()).reason,'ACCOUNT_LAYOUT');assert.equal(requests(),0);
});
