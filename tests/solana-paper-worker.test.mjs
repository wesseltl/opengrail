import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperWorker} from '../scripts/solana-paper-worker.mjs';
import {replayPaperJournal} from '../scripts/solana-paper-sampled-replay.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
function quote(side,id) {
  const buy=side==='buy',mark=side==='mark';
  const inputMint=buy?sol:token,outputMint=buy?token:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':mark?'9000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':mark?'8800000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:`${id}-${side}`,router:'metis',gasless:false,
    routePlan:[{bps:10000,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:token,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000};
}
const round=id=>[pool,quote('buy',id),pool,quote('mark',id),pool,quote('sell',id)];
async function setup(t,replies=[...round(1),...round(2)]) {
  const directory=await mkdtemp(join(tmpdir(),'og-worker-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let now=1000,requests=0;
  const config={tokenMint:token,entryAmount:'10000000',initialCash:'20000000',intervalMs:60000,maxTicks:2,durationMs:600000};
  const advance=async ms=>{now+=ms;};
  const options={directory,config,clock:()=>++now,wait:advance,accountWait:advance,
    fetcher:async(url,opts)=>{
      assert.equal(opts.method,'GET');assert.equal(new URL(url).searchParams.has('taker'),false);
      if(new URL(url).searchParams.get('inputMint')===token) assert.equal(new URL(url).searchParams.get('amount'),'49750000');
      assert.ok(requests<replies.length);const body=replies[requests++];
      if(body instanceof Error) throw body;
      return new Response(JSON.stringify(body),{status:200});
    }};
  const records=async()=> (await readFile(join(directory,'worker.jsonl'),'utf8')).trimEnd().split('\n').map(JSON.parse);
  return {options,records,requests:()=>requests,advance,directory};
}
test('worker entry point runs two real account ticks serially with frozen config and independently replayable journals',async t=>{
  const {options,records,requests,directory}=await setup(t);
  const result=await runPaperWorker(options),r=await records();
  assert.equal(result.reason,'TICK_LIMIT');assert.equal(result.attempted,2);
  assert.equal(result.lastResult.cash,'21858000');assert.equal(result.lastResult.closedTrades,2);
  assert.equal(result.lastResult.sampledMaxDrawdownBps,531);assert.equal(result.sourceMode,'INJECTED_FIXTURE_OR_TRANSPORT');
  assert.deepEqual(r.map(x=>x.kind),['START','TICK_INTENT','TICK_RESULT','TICK_INTENT','TICK_RESULT','END']);
  assert.deepEqual(r[0].config,options.config);assert.ok(r[3].at-r[2].at>=60000);assert.equal(requests(),12);
  for(let n=1;n<=2;n++) {
    const raw=await readFile(join(directory,'account',`attempt-00${n}.jsonl`),'utf8');
    assert.deepEqual(replayPaperJournal(raw).result,r[n*2].result.result);
  }
  await assert.rejects(runPaperWorker(options),/WORKER_DIRECTORY_NOT_EMPTY/);assert.equal(requests(),12);
});
test('transport failure retains no-entry evidence and stops without retrying',async t=>{
  const {options,records,requests}=await setup(t,[new TypeError('fetch failed',{cause:{code:'EAI_AGAIN'}})]);
  const r=await runPaperWorker(options);assert.equal(r.reason,'NO_CLOSED_TRADE');
  assert.equal(r.lastResult.closedTrades,0);assert.equal(requests(),1);
  assert.equal((await records()).at(-1).result.lastResult.result.reason,'ENTRY_POOL_REJECTED');
});
test('unavailable exit retains open inventory and blocks further worker attempts',async t=>{
  const {options,requests}=await setup(t,[...round(1).slice(0,5),new TypeError('fetch failed')]);
  const r=await runPaperWorker(options);assert.equal(r.reason,'ACCOUNT_STOP');
  assert.equal(r.lastResult.status,'POSITION_QUARANTINED');assert.equal(r.lastResult.inventory,'49750000');
  assert.equal(r.lastResult.netRealizedPnl,null);assert.equal(requests(),6);
});
test('cooperative stop during admitted trade lets that trade finish, then stops',async t=>{
  const {options,requests,advance}=await setup(t,round(1));const control=new AbortController();
  const r=await runPaperWorker({...options,signal:control.signal,accountWait:async ms=>{control.abort();await advance(ms);}});
  assert.equal(r.reason,'STOP_REQUESTED');assert.equal(r.lastResult.closedTrades,1);assert.equal(requests(),6);
});
test('interruption after buy retains unfinished account and worker journals, refuses reuse',async t=>{
  const {options,records,requests,directory}=await setup(t,round(1));
  await assert.rejects(runPaperWorker({...options,accountWait:async()=>{throw Error('fixture interruption');}}),/fixture interruption/);
  assert.deepEqual((await records()).map(x=>x.kind),['START','TICK_INTENT']);
  const raw=await readFile(join(directory,'account','attempt-001.jsonl'),'utf8');
  assert.equal(replayPaperJournal(raw).status,'INCOMPLETE');assert.ok((await readdir(join(directory,'account'))).includes('.paper-lock'));
  await assert.rejects(runPaperWorker(options),/WORKER_DIRECTORY_NOT_EMPTY/);assert.equal(requests(),2);
});
test('concurrent worker admission has at most one winner',async t=>{
  const {options,requests}=await setup(t,[[]]);
  const r=await Promise.allSettled([runPaperWorker(options),runPaperWorker(options)]);
  assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(requests(),1);
});
test('insufficient remaining horizon prevents a second tick, no catch-up',async t=>{
  const {options,requests}=await setup(t,round(1));
  const r=await runPaperWorker({...options,config:{...options.config,durationMs:250000}});
  assert.equal(r.reason,'HORIZON_ADMISSION_STOP');assert.equal(r.attempted,1);assert.equal(requests(),6);
});
test('invalid cadence is rejected before creating evidence or making requests',async t=>{
  const {options,requests,directory}=await setup(t,[]);
  await assert.rejects(runPaperWorker({...options,config:{...options.config,intervalMs:1}}),/WORKER_CONFIG/);
  assert.deepEqual(await readdir(directory),[]);assert.equal(requests(),0);
});
test('early scheduler wake fails closed without a second trade',async t=>{
  const {options,requests,records}=await setup(t,round(1));
  await assert.rejects(runPaperWorker({...options,wait:async()=>{}}),/WORKER_EARLY_WAKE/);
  assert.equal(requests(),6);assert.equal((await records()).at(-1).kind,'TICK_RESULT');
});
