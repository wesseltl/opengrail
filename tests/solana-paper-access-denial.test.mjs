import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperAttempt} from '../scripts/solana-paper-sampled-runner.mjs';
import {replayPaperJournal} from '../scripts/solana-paper-sampled-replay.mjs';
import {inspectObservation} from '../scripts/solana-public-quote-evidence.mjs';
import {RULES} from '../scripts/solana-paper-sampled-runner.mjs';

const sol='So11111111111111111111111111111111111111112';
const mint='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:mint},quoteToken:{address:sol},liquidity:{usd:20000}}];
function quote(side) {
  const buy=side==='buy',mark=side==='mark';
  const inputMint=buy?sol:mint,outputMint=buy?mint:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':mark?'9000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':mark?'8800000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:side,router:'metis',gasless:false,
    routePlan:[{bps:10000,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:mint,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000};
}
const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
async function attempt(t,{markPool=null,markQuote=null,entryPool=null,zeroFee=false}={}) {
  const dir=await mkdtemp(join(tmpdir(),'og-access-denial-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'journal.jsonl');let now=1000,pools=0,quotes=0;
  const calls=[],waits=[];
  const result=await runPaperAttempt({path,tokenMint:mint,entryAmount:'10000000',initialCash:'20000000',
    clock:()=>++now,wait:async ms=>{waits.push(ms);now+=ms;},fetcher:async(url,opts)=>{
      const u=new URL(url);assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');
      assert.equal(opts.redirect,'error');assert.equal(u.searchParams.has('taker'),false);assert.equal(u.searchParams.has('payer'),false);
      if(u.hostname==='api.dexscreener.com') {
        pools++;calls.push('pool-'+pools);
        if(pools===1&&entryPool) return entryPool;
        if(pools===2&&markPool) return markPool;
        return json(pool);
      }
      assert.equal(u.hostname,'api.jup.ag');quotes++;
      const side=u.searchParams.get('inputMint')===sol?'buy':pools===2?'mark':'sell';calls.push(side);
      assert.equal(u.searchParams.get('amount'),side==='buy'?'10000000':'49750000');
      if(side==='mark'&&markQuote) return markQuote;
      const q=quote(side);if(zeroFee) Object.assign(q,{signatureFeeLamports:0,prioritizationFeeLamports:0,rentFeeLamports:0});
      return json(q);
    }});
  const raw=await readFile(path,'utf8'),records=raw.trimEnd().split('\n').map(JSON.parse);
  const replay=replayPaperJournal(raw);assert.equal(replay.status,'VERIFIED_MODEL_RESULT');
  assert.deepEqual(replay.result,result);assert.deepEqual(records.at(-1).result,result);
  return {result,records,calls,waits};
}
function quarantined({result,records,calls,waits},expected,status) {
  assert.equal(result.reason,'MARK_PROVIDER_ACCESS_DENIED');
  assert.equal(result.mark.reason,expected);
  assert.equal(result.position.status,'OPEN_UNVALUED');assert.equal(result.position.inventory,'49750000');
  assert.equal(result.position.cash,'9992000');assert.equal(result.position.networkFeesBase,'8000');
  assert.equal(result.position.closedTrades,0);assert.equal(result.position.netRealizedPnl,null);
  assert.equal(result.position.sampledMaxDrawdownBps,null);assert.equal(result.position.acceptedMarks,0);
  assert.equal(calls.includes('pool-3'),false);assert.equal(calls.includes('sell'),false);assert.equal(waits.length,1);
  assert.equal(records.some(r=>r.kind==='EXIT_INTENT'),false);
  const obs=records.find(r=>r.kind==='OBSERVATION'&&r.receipt.httpStatus===status);assert.ok(obs);
  assert.equal(obs.inspection.status,'REJECTED');
  assert.deepEqual(records.slice(-2).map(r=>r.kind),['MARK_OUTCOME','END']);
  return obs;
}
test('DEX 403 at mark terminates before another pool or Jupiter request',async t=>{
  const run=await attempt(t,{markPool:json({error:'fixture forbidden'},403)});
  const obs=quarantined(run,'MARK_POOL_ACCESS_DENIED',403);
  assert.deepEqual(run.calls,['pool-1','buy','pool-2']);assert.equal(obs.receipt.failure,null);
  assert.match(obs.receipt.body,/fixture forbidden/);
});
test('DEX 401 and an unreadable refusal body still stop the attempt',async t=>{
  const run=await attempt(t,{markPool:new Response(null,{status:401})});
  const obs=quarantined(run,'MARK_POOL_ACCESS_DENIED',401);
  assert.equal(obs.receipt.failure,'TRANSPORT');assert.equal(obs.receipt.body,'');
});
test('Jupiter 403 during mark also prohibits subsequent provider requests',async t=>{
  const run=await attempt(t,{markQuote:json({error:'fixture forbidden'},403)});
  quarantined(run,'MARK_QUOTE_ACCESS_DENIED',403);
  assert.deepEqual(run.calls,['pool-1','buy','pool-2','mark']);
});
test('ordinary transient mark failure preserves the planned exit and no fictitious mark',async t=>{
  const run=await attempt(t,{markPool:json({error:'fixture unavailable'},503)});
  assert.equal(run.result.mark.reason,'MARK_POOL_REJECTED');assert.equal(run.result.position.acceptedMarks,0);
  assert.deepEqual(run.calls,['pool-1','buy','pool-2','pool-3','sell']);
  assert.equal(run.result.position.netRealizedPnl,'929000');
});
test('valid synthetic roundtrip, v19 minimum and entry denial remain unchanged',async t=>{
  const good=await attempt(t);assert.equal(good.result.position.netRealizedPnl,'929000');
  assert.equal(good.result.position.networkFeesBase,'16000');assert.equal(good.result.position.closedTrades,1);
  const zero=await attempt(t,{zeroFee:true});assert.equal(zero.result.position.status,'NO_ENTRY');
  assert.equal(zero.records[4].inspection.reason,'SIGNATURE_FEE_BELOW_MINIMUM');
  const denied=await attempt(t,{entryPool:json({error:'fixture forbidden'},403)});
  assert.deepEqual(denied.calls,['pool-1']);assert.equal(denied.result.position.netRealizedPnl,null);
});
test('legacy v8 denial history remains verifiable but v27 rejects a continuation after denial',async t=>{
  // Reconstruct the historical v8 path using the still-supported 503 mark path.
  // Its prior logic treated HTTP 403 and 503 identically. No network request is made.
  const {records}=await attempt(t,{markPool:json({error:'fixture forbidden'},503)});
  const obs=records.find(r=>r.kind==='OBSERVATION'&&r.receipt.httpStatus===503);
  obs.receipt.httpStatus=403;obs.inspection=inspectObservation(obs.request,obs.receipt,RULES);
  records[0].method='solana-paper-sampled-v8';
  const raw=()=>records.map(r=>JSON.stringify(r)).join('\n')+'\n';
  assert.equal(replayPaperJournal(raw()).status,'VERIFIED_MODEL_RESULT');
  records[0].method='solana-paper-sampled-v27';
  assert.equal(replayPaperJournal(raw()).status,'INVALID');
});

test('the existing account entry point quarantines the open inventory and blocks another tick',async t=>{
  const {runPaperAccountTick}=await import('../scripts/solana-paper-sampled-account.mjs');
  const directory=await mkdtemp(join(tmpdir(),'og-access-account-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  let now=1000,calls=0;
  const replies=[json(pool),json(quote('buy')),json({error:'fixture forbidden'},403)];
  const options={directory,tokenMint:mint,entryAmount:'10000000',initialCash:'20000000',
    clock:()=>++now,wait:async ms=>{now+=ms;},fetcher:async()=>{
      assert.ok(calls<replies.length);return replies[calls++];
    }};
  const first=await runPaperAccountTick(options);
  assert.equal(first.status,'POSITION_QUARANTINED');assert.equal(first.inventory,'49750000');
  assert.equal(first.result.reason,'MARK_PROVIDER_ACCESS_DENIED');assert.equal(first.netRealizedPnl,null);
  assert.equal(first.markCoverage,'INCOMPLETE');assert.equal(calls,3);
  const path=join(directory,'attempt-001.jsonl');const raw=await readFile(path,'utf8');
  const second=await runPaperAccountTick(options);
  assert.equal(second.status,'BLOCKED');assert.equal(second.reason,'UNRESOLVED_POSITION');
  assert.equal(calls,3);assert.equal(await readFile(path,'utf8'),raw);
});
