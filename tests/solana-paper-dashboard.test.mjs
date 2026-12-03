import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {runPaperWorker} from '../scripts/solana-paper-worker.mjs';
import {readPaperDashboard} from '../scripts/solana-paper-dashboard.mjs';
const sol='So11111111111111111111111111111111111111112',token='11111111111111111111111111111112',pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
function quote(side,id,loss=false){
  const buy=side==='buy',mark=side==='mark',inputMint=buy?sol:token,outputMint=buy?token:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':mark?'9000000':loss?'8000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':mark?'8800000':loss?'7800000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:`${id}-${side}`,router:'metis',gasless:false,
    routePlan:[{bps:10000,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],inUsdValue:2,priceImpact:0.2,
    feeMint:token,feeBps:20,signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000};
}
const round=(id,loss=false)=>[pool,quote('buy',id),pool,quote('mark',id),pool,quote('sell',id,loss)];
async function setup(t,replies=[...round(1),...round(2,true)]){
  const directory=await mkdtemp(join(tmpdir(),'og-dashboard-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  let now=1000,requests=0;const advance=async ms=>{now+=ms;};
  const options={directory,config:{tokenMint:token,entryAmount:'10000000',initialCash:'20000000',intervalMs:60000,maxTicks:2,durationMs:600000},
    clock:()=>++now,wait:advance,accountWait:advance,fetcher:async(url,opts)=>{
      assert.equal(opts.method,'GET');assert.equal(new URL(url).searchParams.has('taker'),false);
      const body=replies[requests++];assert.notEqual(body,undefined);if(body instanceof Error)throw body;
      return new Response(JSON.stringify(body),{status:200});}};
  return {directory,options,requests:()=>requests};
}
test('same worker entry point, two closed trades including loss, offline CLI agrees and does not change files',async t=>{
  const {directory,options,requests}=await setup(t);const result=await runPaperWorker(options);
  const before=await readFile(join(directory,'worker.jsonl'));const view=await readPaperDashboard(directory);
  assert.equal(view.status,'RECONCILED_TERMINAL_MODEL');assert.equal(view.liveness,'UNKNOWN');
  assert.equal(view.sourceMode,'INJECTED_FIXTURE_OR_TRANSPORT');assert.equal(view.metrics.closedTrades,2);
  assert.equal(view.metrics.netRealizedPnl,'-1127000');assert.equal(view.metrics.cash,result.lastResult.cash);
  assert.equal(view.metrics.networkFeesLamports,'32000');assert.equal(view.metrics.sampledMaxDrawdownBps,result.lastResult.sampledMaxDrawdownBps);
  assert.equal(view.metrics.maxDrawdown,null);assert.equal(view.metrics.benchmark,'UNCHANGED_SOL_RESERVE_NOT_FIAT_CASH');
  assert.deepEqual(view.attempts.map(x=>x.netRealizedPnl),['929000','-2056000']);assert.equal(requests(),12);
  const cli=execFileSync(process.execPath,['scripts/solana-paper-dashboard.mjs',directory],{encoding:'utf8'});
  assert.deepEqual(JSON.parse(cli),view);assert.deepEqual(await readFile(join(directory,'worker.jsonl')),before);
  assert.deepEqual((await readdir(directory)).sort(),['account','worker.jsonl']);
});
test('coherent forged worker summary is rejected against original account replay',async t=>{
  const {directory,options}=await setup(t);await runPaperWorker(options);const path=join(directory,'worker.jsonl');
  const records=(await readFile(path,'utf8')).trimEnd().split('\n').map(JSON.parse);
  records.at(-2).result.netRealizedPnl='999999';records.at(-1).result.lastResult.netRealizedPnl='999999';
  await writeFile(path,records.map(x=>JSON.stringify(x)).join('\n')+'\n');
  const view=await readPaperDashboard(directory);assert.equal(view.status,'UNVERIFIED_EVIDENCE');assert.equal(view.metrics,null);
});
test('open inventory from failed exit is retained with unknown net result',async t=>{
  const {directory,options}=await setup(t,[...round(1).slice(0,5),new TypeError('fetch failed')]);await runPaperWorker(options);
  const view=await readPaperDashboard(directory);assert.equal(view.status,'RECONCILED_TERMINAL_MODEL');
  assert.equal(view.stopReason,'ACCOUNT_STOP');assert.equal(view.metrics.inventory,'49750000');assert.equal(view.metrics.netRealizedPnl,null);assert.equal(view.metrics.closedTrades,0);
});
test('transport failure is verified no-entry, not a closed trade',async t=>{
  const {directory,options}=await setup(t,[new TypeError('fetch failed')]);await runPaperWorker(options);
  const view=await readPaperDashboard(directory);assert.equal(view.status,'RECONCILED_TERMINAL_MODEL');assert.equal(view.metrics.closedTrades,0);
  assert.equal(view.metrics.netRealizedPnl,'0');assert.equal(view.metrics.sampledMaxDrawdownBps,null);assert.equal(view.attempts[0].reason,'ENTRY_POOL_REJECTED');
});
test('interrupted worker never reports totals or running status',async t=>{
  const {directory,options}=await setup(t,round(1));await assert.rejects(runPaperWorker({...options,accountWait:async()=>{throw Error('interrupt');}}),/interrupt/);
  const view=await readPaperDashboard(directory);assert.equal(view.status,'INCOMPLETE_OR_ACTIVE');assert.equal(view.metrics,null);assert.equal(view.liveness,'UNKNOWN');
});
test('substituted symlink journal and changed raw account evidence are rejected',async t=>{
  const {directory,options}=await setup(t);await runPaperWorker(options);const path=join(directory,'account','attempt-001.jsonl');
  const raw=await readFile(path,'utf8');await writeFile(path,raw.replace('50000000','50000001'));
  assert.equal((await readPaperDashboard(directory)).status,'UNVERIFIED_EVIDENCE');await writeFile(path,raw);
  await rm(path);await symlink('attempt-002.jsonl',path);assert.equal((await readPaperDashboard(directory)).status,'UNVERIFIED_EVIDENCE');
});
