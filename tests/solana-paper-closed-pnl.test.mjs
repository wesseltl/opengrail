import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {runPaperWorker} from '../scripts/solana-paper-worker.mjs';
import {readPaperDashboard} from '../scripts/solana-paper-dashboard.mjs';
import {renderPaperDashboard} from '../scripts/solana-paper-dashboard-html.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112',pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
function quote(side,id,loss=false){
  const buy=side==='buy',mark=side==='mark',inputMint=buy?sol:token,outputMint=buy?token:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':mark?'9000000':loss?'8000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':mark?'8800000':loss?'7800000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:`${id}-${side}`,router:'metis',gasless:false,
    routePlan:[{bps:10000,percent:100,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:token,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000};
}
const round=(id,loss=false)=>[pool,quote('buy',id),pool,quote('mark',id),pool,quote('sell',id,loss)];
const openRound=id=>[...round(id).slice(0,5),new TypeError('synthetic unavailable exit')];
async function attempt(t,replies,initialCash='20000000'){
  const directory=await mkdtemp(join(tmpdir(),'og-closed-pnl-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let now=1000,requests=0;
  const advance=async ms=>{now+=ms;};
  const result=await runPaperWorker({directory,config:{tokenMint:token,entryAmount:'10000000',initialCash,
    intervalMs:60000,maxTicks:2,durationMs:600000},clock:()=>++now,wait:advance,accountWait:advance,
    fetcher:async(url,opts)=>{
      const u=new URL(url);assert.equal(opts.method,'GET');assert.equal(u.searchParams.has('taker'),false);
      if(u.hostname==='api.jup.ag'){
        assert.equal(u.pathname,'/swap/v2/order');
        assert.equal(u.searchParams.get('amount'),u.searchParams.get('inputMint')===sol?'10000000':'49750000');
      }
      assert.ok(requests<replies.length);const body=replies[requests++];if(body instanceof Error)throw body;
      return new Response(JSON.stringify(body),{status:200});
    }});
  assert.equal(requests,replies.length);
  const snapshot=async()=>Promise.all(['worker.jsonl',...(await readdir(join(directory,'account'))).sort().map(x=>join('account',x))]
    .map(async path=>[path,await readFile(join(directory,path),'utf8')]));
  const before=await snapshot(),view=await readPaperDashboard(directory);
  assert.equal(view.status,'RECONCILED_TERMINAL_MODEL');assert.equal(view.sourceMode,'INJECTED_FIXTURE_OR_TRANSPORT');
  const json=execFileSync(process.execPath,['scripts/solana-paper-dashboard.mjs',directory],{encoding:'utf8'});
  const html=execFileSync(process.execPath,['scripts/solana-paper-dashboard-html.mjs',directory],{encoding:'utf8'});
  assert.deepEqual(JSON.parse(json),view);assert.equal(html,renderPaperDashboard(view));
  assert.deepEqual(await snapshot(),before);
  return {directory,result,view,html};
}
test('closed loss stays visible when the next position cannot sell',async t=>{
  const {result,view,html}=await attempt(t,[...round(1,true),...openRound(2)]);
  assert.equal(result.reason,'ACCOUNT_STOP');assert.equal(view.metrics.closedTrades,1);
  assert.equal(view.metrics.netRealizedPnl,null);assert.equal(view.metrics.closedTradeNetRealizedPnl,'-2056000');
  assert.equal(view.metrics.openPositionCostBasisLamports,'10008000');assert.equal(view.metrics.cash,'7936000');
  assert.equal(view.metrics.inventory,'49750000');assert.equal(view.metrics.networkFeesLamports,'24000');
  assert.deepEqual(view.attempts.map(x=>x.netRealizedPnl),['-2056000',null]);
  assert.match(html,/Closed-trade net P&amp;L<\/dt><dd>-0\.002056000 SOL/);
  assert.match(html,/Open position cost basis<\/dt><dd>0\.010008000 SOL/);
  assert.match(html,/Net realized P&amp;L<\/dt><dd>Unknown/);
});
test('closed profit is not presented as the full result with unresolved inventory',async t=>{
  const {view,html}=await attempt(t,[...round(1),...openRound(2)]);
  assert.equal(view.metrics.closedTradeNetRealizedPnl,'929000');assert.equal(view.metrics.netRealizedPnl,null);
  assert.equal(view.metrics.openPositionCostBasisLamports,'10008000');assert.equal(view.metrics.cash,'10921000');
  assert.match(html,/Closed-trade net P&amp;L<\/dt><dd>0\.000929000 SOL/);
  assert.match(html,/Net realized P&amp;L<\/dt><dd>Unknown/);
});
test('flat account subtotal equals the total, including both closed trade costs exactly once',async t=>{
  const {view}=await attempt(t,[...round(1),...round(2,true)]);
  assert.equal(view.metrics.closedTrades,2);assert.equal(view.metrics.netRealizedPnl,'-1127000');
  assert.equal(view.metrics.closedTradeNetRealizedPnl,'-1127000');assert.equal(view.metrics.openPositionCostBasisLamports,'0');
  assert.equal(view.metrics.networkFeesLamports,'32000');
});
test('no closed trades have a zero closed subtotal, not a fictional open position result',async t=>{
  const opened=await attempt(t,openRound(1));assert.equal(opened.view.metrics.closedTrades,0);
  assert.equal(opened.view.metrics.closedTradeNetRealizedPnl,'0');assert.equal(opened.view.metrics.netRealizedPnl,null);
  assert.equal(opened.view.metrics.openPositionCostBasisLamports,'10008000');
  const empty=await attempt(t,[new TypeError('synthetic no pool')]);assert.equal(empty.view.metrics.closedTrades,0);
  assert.equal(empty.view.metrics.closedTradeNetRealizedPnl,'0');assert.equal(empty.view.metrics.netRealizedPnl,'0');
  assert.equal(empty.view.metrics.openPositionCostBasisLamports,'0');
});
test('cash exhaustion after a loss preserves the closed subtotal and no open cost basis',async t=>{
  const {view}=await attempt(t,round(1,true),'11000000');
  assert.equal(view.accountStopReason,'INSUFFICIENT_CASH');assert.equal(view.metrics.closedTrades,1);
  assert.equal(view.metrics.closedTradeNetRealizedPnl,'-2056000');assert.equal(view.metrics.netRealizedPnl,'-2056000');
  assert.equal(view.metrics.openPositionCostBasisLamports,'0');
});
test('forged closed outcome is rejected rather than used as a subtotal',async t=>{
  const {directory}=await attempt(t,[...round(1,true),...openRound(2)]);
  const path=join(directory,'worker.jsonl');
  const records=(await readFile(path,'utf8')).trimEnd().split('\n').map(JSON.parse);
  records[2].result.netRealizedPnl='999999';
  await writeFile(path,records.map(x=>JSON.stringify(x)).join('\n')+'\n');
  const view=await readPaperDashboard(directory);assert.equal(view.status,'UNVERIFIED_EVIDENCE');assert.equal(view.metrics,null);
  assert.doesNotMatch(renderPaperDashboard(view),/Closed-trade net P&amp;L|999999/);
});
