import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperAttempt} from '../scripts/solana-paper-sampled-runner.mjs';
import {replayPaperJournal} from '../scripts/solana-paper-sampled-replay.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const other='11111111111111111111111111111114';
const pool={chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}};
const low={...pool,liquidity:{usd:100}};
const conflict={...pool,baseToken:{address:other}};
const normal=[pool];
function quote(side) {
  const buy=side==='buy',mark=side==='mark';
  const inputMint=buy?sol:token,outputMint=buy?token:sol;
  const inAmount=buy?'10000000':'49750000',outAmount=buy?'50000000':mark?'9000000':'11000000';
  return {inputMint,outputMint,inAmount,outAmount,otherAmountThreshold:buy?'49000000':mark?'8800000':'10800000',
    swapMode:'ExactIn',transaction:null,requestId:side,router:'metis',gasless:false,
    routePlan:[{bps:10000,percent:100,swapInfo:{ammKey:pair,inputMint,outputMint,inAmount,outAmount}}],
    inUsdValue:2,priceImpact:0.2,feeMint:token,feeBps:20,
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000};
}
async function attempt(t,{entry=normal,mark=normal,exit=normal}={}) {
  const dir=await mkdtemp(join(tmpdir(),'og-pool-identity-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'journal.jsonl');
  let now=1000,pools=0,quotes=0;
  const sides=['buy','mark','sell'];
  const result=await runPaperAttempt({path,tokenMint:token,entryAmount:'10000000',initialCash:'20000000',
    clock:()=>++now,wait:async ms=>{now+=ms;},fetcher:async(url,opts)=>{
      assert.equal(opts.method,'GET');
      const u=new URL(url);assert.equal(u.searchParams.has('taker'),false);
      let body;
      if(u.hostname==='api.dexscreener.com') body=[entry,mark,exit][pools++];
      else {
        assert.equal(u.hostname,'api.jup.ag');quotes++;
        const side=u.searchParams.get('inputMint')===sol?'buy':pools===2?'mark':'sell';
        assert.ok(sides.includes(side));
        if(side!=='buy') assert.equal(u.searchParams.get('amount'),'49750000');
        body=quote(side);
      }
      return new Response(JSON.stringify(body),{status:200});
    }});
  const raw=await readFile(path,'utf8'),records=raw.trimEnd().split('\n').map(JSON.parse);
  const replay=replayPaperJournal(raw);
  assert.equal(replay.status,'VERIFIED_MODEL_RESULT');assert.deepEqual(replay.result,result);
  return {result,records,pools,quotes};
}
function rejection(records,expected) {
  const r=records.find(r=>r.kind==='OBSERVATION'&&r.inspection.reason==='AMBIGUOUS_POOL_ID');
  assert.ok(r);assert.deepEqual(JSON.parse(r.receipt.body),expected);
}
test('unique pool identity permits the unchanged roundtrip',async t=>{
  const {result,quotes}=await attempt(t);
  assert.equal(result.position.netRealizedPnl,'929000');assert.equal(quotes,3);
});
test('entry rejects contradictory liquidity even when the low record is screened out',async t=>{
  const entry=[pool,low];const {result,records,quotes}=await attempt(t,{entry});
  assert.equal(result.position.status,'NO_ENTRY');assert.equal(result.position.cash,'20000000');
  assert.equal(quotes,0);rejection(records,entry);
});
test('exit rejects a duplicated pool address even when the second record has another mint',async t=>{
  const exit=[pool,conflict];const {result,records,quotes}=await attempt(t,{exit});
  assert.equal(result.position.status,'OPEN_UNVALUED');assert.equal(result.position.inventory,'49750000');
  assert.equal(result.position.closedTrades,0);assert.equal(result.position.netRealizedPnl,null);
  assert.equal(quotes,2);rejection(records,exit);
});
test('ambiguous mark is not valued but a fresh unique exit may close',async t=>{
  const mark=[low,pool];const {result,records,quotes}=await attempt(t,{mark});
  assert.equal(result.mark.status,'MISSING_MARK');assert.equal(result.position.acceptedMarks,0);
  assert.equal(result.position.sampledMaxDrawdownBps,null);assert.equal(result.position.netRealizedPnl,'929000');
  assert.equal(quotes,2);rejection(records,mark);
});
test('duplicates of unrelated pool addresses do not invalidate the uniquely matched pool',async t=>{
  const extra={...pool,pairAddress:other,baseToken:{address:other}};
  const {result}=await attempt(t,{entry:[pool,extra,extra]});
  assert.equal(result.position.netRealizedPnl,'929000');
});
