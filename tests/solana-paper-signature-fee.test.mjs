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
const pool={chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}};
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
async function attempt(t,mutate=q=>q) {
  const dir=await mkdtemp(join(tmpdir(),'og-signature-fee-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'journal.jsonl');
  let now=1000,pools=0,quotes=0;
  const result=await runPaperAttempt({path,tokenMint:token,entryAmount:'10000000',initialCash:'20000000',
    clock:()=>++now,wait:async ms=>{now+=ms;},fetcher:async(url,opts)=>{
      assert.equal(opts.method,'GET');
      const u=new URL(url);assert.equal(u.searchParams.has('taker'),false);
      let body;
      if(u.hostname==='api.dexscreener.com') {pools++;body=[pool];}
      else {
        assert.equal(u.hostname,'api.jup.ag');quotes++;
        const side=u.searchParams.get('inputMint')===sol?'buy':pools===2?'mark':'sell';
        if(side!=='buy') assert.equal(u.searchParams.get('amount'),'49750000');
        body=mutate(quote(side),side);
      }
      return new Response(JSON.stringify(body),{status:200});
    }});
  const raw=await readFile(path,'utf8'),records=raw.trimEnd().split('\n').map(JSON.parse);
  const replay=replayPaperJournal(raw);
  assert.equal(replay.status,'VERIFIED_MODEL_RESULT');assert.deepEqual(replay.result,result);
  return {result,records,quotes};
}
function rejection(records,side,fee) {
  const r=records.find(r=>r.kind==='OBSERVATION'&&r.inspection.reason==='SIGNATURE_FEE_BELOW_MINIMUM');
  assert.ok(r);const b=JSON.parse(r.receipt.body);
  assert.equal(b.requestId,side);assert.equal(b.signatureFeeLamports,fee);
  assert.equal(r.inspection.evidence.rawBody,r.receipt.body);
}
test('valid base fees are included once; priority and rent may be zero',async t=>{
  const {result}=await attempt(t,q=>({...q,prioritizationFeeLamports:0,rentFeeLamports:0}));
  assert.equal(result.position.closedTrades,1);assert.equal(result.position.networkFeesBase,'10000');
  assert.equal(result.position.netRealizedPnl,'935000');
});
test('a zero signature fee prevents an entry',async t=>{
  const {result,records,quotes}=await attempt(t,(q,side)=>side==='buy'?{...q,signatureFeeLamports:0}:q);
  assert.equal(result.position.status,'NO_ENTRY');assert.equal(result.position.cash,'20000000');
  assert.equal(quotes,1);rejection(records,'buy',0);
});
test('a subminimum sale fee cannot close the position',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='sell'?{...q,signatureFeeLamports:4999}:q);
  assert.equal(result.position.status,'OPEN_UNVALUED');assert.equal(result.position.inventory,'49750000');
  assert.equal(result.position.closedTrades,0);assert.equal(result.position.netRealizedPnl,null);
  rejection(records,'sell',4999);
});
test('a subminimum mark fee cannot create an equity sample',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='mark'?{...q,signatureFeeLamports:0}:q);
  assert.equal(result.mark.status,'MISSING_MARK');assert.equal(result.position.acceptedMarks,0);
  assert.equal(result.position.sampledMaxDrawdownBps,null);assert.equal(result.position.netRealizedPnl,'929000');
  rejection(records,'mark',0);
});
test('an absent signature fee is still unknown, never silently zero',async t=>{
  const {result,records}=await attempt(t,q=>{const {signatureFeeLamports,...rest}=q;return rest;});
  assert.equal(result.position.status,'NO_ENTRY');
  assert.equal(result.reason,'UNKNOWN_OR_INVALID_COST');
  const r=records.find(r=>r.kind==='OBSERVATION'&&r.request.kind==='QUOTE');
  assert.equal(r.inspection.networkFees.signatureFeeLamports,null);
});
