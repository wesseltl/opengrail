import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {runPaperWorker} from '../scripts/solana-paper-worker.mjs';
import {readPaperDashboard} from '../scripts/solana-paper-dashboard.mjs';
import {renderPaperDashboard} from '../scripts/solana-paper-dashboard-html.mjs';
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
async function setup(t,replies){
  const directory=await mkdtemp(join(tmpdir(),'og-html-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  let now=1000,requests=0;const advance=async ms=>{now+=ms;};
  const options={directory,config:{tokenMint:token,entryAmount:'10000000',initialCash:'20000000',intervalMs:60000,maxTicks:2,durationMs:600000},
    clock:()=>++now,wait:advance,accountWait:advance,fetcher:async(url,opts)=>{
      assert.equal(opts.method,'GET');assert.equal(new URL(url).searchParams.has('taker'),false);
      const body=replies[requests++];assert.notEqual(body,undefined);if(body instanceof Error)throw body;
      return new Response(JSON.stringify(body),{status:200});}};
  return {directory,options,requests:()=>requests};
}
const cli=directory=>spawnSync(process.execPath,['scripts/solana-paper-dashboard-html.mjs',directory],{encoding:'utf8'});
async function snapshot(directory){
  const files=(await readdir(join(directory,'account'))).sort();
  return Promise.all(['worker.jsonl',...files.map(x=>join('account',x))].map(async x=>[x,await readFile(join(directory,x))]));
}
test('actual worker and account replay feed HTML CLI without changing journals; losing run remains visible',async t=>{
  const {directory,options,requests}=await setup(t,[...round(1),...round(2,true)]);await runPaperWorker(options);
  const before=await snapshot(directory);const view=await readPaperDashboard(directory),r=cli(directory);
  assert.equal(view.metrics.netRealizedPnl,'-1127000');assert.equal(r.status,0,r.stderr);assert.equal(r.stdout,renderPaperDashboard(view));
  assert.match(r.stdout,/-0\.001127000 SOL/);assert.match(r.stdout,/0\.000032000 SOL/);assert.match(r.stdout,/CLOSED_SIMULATION/);assert.match(r.stdout,/not actual-market evidence/);
  assert.equal(requests(),12);assert.deepEqual(await snapshot(directory),before);assert.deepEqual((await readdir(directory)).sort(),['account','worker.jsonl']);
});
test('failed exit and no-entry remain distinct at HTML CLI boundary',async t=>{
  const open=await setup(t,[...round(1).slice(0,5),new TypeError('fetch failed')]);await runPaperWorker(open.options);
  const a=cli(open.directory);assert.equal(a.status,0);assert.match(a.stdout,/Open inventory remains/);assert.match(a.stdout,/Net realized P&amp;L<\/dt><dd>Unknown/);assert.match(a.stdout,/49750000/);
  const empty=await setup(t,[new TypeError('fetch failed')]);await runPaperWorker(empty.options);
  const b=cli(empty.directory);assert.equal(b.status,0);assert.match(b.stdout,/ENTRY_POOL_REJECTED/);assert.match(b.stdout,/Closed trades<\/dt><dd>0/);assert.doesNotMatch(b.stdout,/Open inventory remains/);
});
test('interruption and coherent summary tampering fail closed with HTML and nonzero exit',async t=>{
  const interrupted=await setup(t,round(1));await assert.rejects(runPaperWorker({...interrupted.options,accountWait:async()=>{throw Error('interrupt');}}),/interrupt/);
  const a=cli(interrupted.directory);assert.equal(a.status,1);assert.match(a.stdout,/Incomplete or active evidence/);assert.doesNotMatch(a.stdout,/Net realized P&amp;L/);
  const forged=await setup(t,[...round(1),...round(2,true)]);await runPaperWorker(forged.options);const path=join(forged.directory,'worker.jsonl');
  const records=(await readFile(path,'utf8')).trimEnd().split('\n').map(JSON.parse);records.at(-2).result.netRealizedPnl='999999';records.at(-1).result.lastResult.netRealizedPnl='999999';
  await writeFile(path,records.map(x=>JSON.stringify(x)).join('\n')+'\n');
  const b=cli(forged.directory);assert.equal(b.status,1);assert.match(b.stdout,/Unverified evidence/);assert.doesNotMatch(b.stdout,/Net realized P&amp;L|999999/);
});
