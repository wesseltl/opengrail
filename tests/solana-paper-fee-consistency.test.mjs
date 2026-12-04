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
    platformFee:{amount:buy?'50000':'49750',feeBps:10,feeMint:token},
    signatureFeeLamports:5000,prioritizationFeeLamports:1000,rentFeeLamports:2000};
}
async function attempt(t,mutate=(q)=>q) {
  const dir=await mkdtemp(join(tmpdir(),'og-fee-consistency-'));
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
function rejection(records,side,amount) {
  const r=records.find(r=>r.kind==='OBSERVATION'&&r.inspection.reason==='PLATFORM_FEE_CONTRADICTION');
  assert.ok(r);const b=JSON.parse(r.receipt.body);
  assert.equal(b.requestId,side);assert.equal(b.platformFee.amount,amount);
  assert.equal(r.inspection.evidence.rawBody,r.receipt.body);
}
test('valid input and output platform fees are retained, not deducted twice',async t=>{
  const {result,records,quotes}=await attempt(t);
  assert.equal(result.position.netRealizedPnl,'929000');assert.equal(quotes,3);
  const decisions=records.filter(r=>r.kind==='DECISION');
  assert.equal(decisions[0].bridge.costEvidence.providerPlatformFee.amount,'50000');
  assert.equal(decisions[2].bridge.costEvidence.providerPlatformFee.amount,'49750');
});
test('a positive output platform fee with zero declared platform rate blocks entry',async t=>{
  const {result,records,quotes}=await attempt(t,(q,side)=>side==='buy'?{...q,platformFee:{...q.platformFee,feeBps:0}}:q);
  assert.equal(result.position.status,'NO_ENTRY');assert.equal(result.position.cash,'20000000');
  assert.equal(quotes,1);rejection(records,'buy','50000');
});
test('an input platform fee above the total rate bound blocks the sale',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='sell'?{...q,platformFee:{...q.platformFee,amount:'99501'}}:q);
  assert.equal(result.position.status,'OPEN_UNVALUED');assert.equal(result.position.inventory,'49750000');
  assert.equal(result.position.closedTrades,0);assert.equal(result.position.netRealizedPnl,null);
  rejection(records,'sell','99501');
});
test('an impossible input fee cannot create a mark; a valid later sale can close',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='mark'?{...q,platformFee:{...q.platformFee,amount:q.inAmount}}:q);
  assert.equal(result.mark.status,'MISSING_MARK');assert.equal(result.position.acceptedMarks,0);
  assert.equal(result.position.sampledMaxDrawdownBps,null);assert.equal(result.position.netRealizedPnl,'929000');
  rejection(records,'mark','49750000');
});
test('legacy quotes with no explicit platformFee retain their existing labelled estimate',async t=>{
  const {result}=await attempt(t,q=>{const {platformFee,...rest}=q;return rest;});
  assert.equal(result.position.netRealizedPnl,'929000');
});

// v24: output-denominated fee bound uses the net output, not input units.
function outputFee(q,amount) {
  return {...q,feeMint:q.outputMint,platformFee:{amount,feeBps:q.feeBps,feeMint:q.outputMint}};
}
test('output platform fee above the total rate bound blocks the buy',async t=>{
  const {result,records,quotes}=await attempt(t,(q,side)=>side==='buy'?outputFee(q,'100202'):q);
  assert.equal(result.position.status,'NO_ENTRY');assert.equal(result.position.cash,'20000000');
  assert.equal(quotes,1);rejection(records,'buy','100202');
});
test('output platform fee above the SOL bound cannot close a sale',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='sell'?outputFee(q,'22046'):q);
  assert.equal(result.position.status,'OPEN_UNVALUED');assert.equal(result.position.inventory,'49750000');
  assert.equal(result.position.closedTrades,0);assert.equal(result.position.netRealizedPnl,null);
  rejection(records,'sell','22046');
});
test('output platform fee above the SOL bound cannot create a mark',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='mark'?outputFee(q,'18038'):q);
  assert.equal(result.mark.status,'MISSING_MARK');assert.equal(result.position.acceptedMarks,0);
  assert.equal(result.position.sampledMaxDrawdownBps,null);assert.equal(result.position.netRealizedPnl,'929000');
  rejection(records,'mark','18038');
});
test('output fee at conservative rounding bounds is not charged a second time',async t=>{
  const {result,records}=await attempt(t,(q,side)=>outputFee(q,side==='buy'?'100201':side==='mark'?'18037':'22045'));
  assert.equal(result.position.closedTrades,1);assert.equal(result.position.netRealizedPnl,'929000');
  assert.equal(result.position.networkFeesBase,'16000');
  const decisions=records.filter(r=>r.kind==='DECISION');
  assert.deepEqual(decisions.map(r=>r.bridge.costEvidence.rateDerivedFeeEstimateAtomic),['100201','18037','22045']);
  assert.deepEqual(decisions.map(r=>r.bridge.costEvidence.providerPlatformFee.feeMint),[token,sol,sol]);
  assert.deepEqual(decisions.map(r=>r.bridge.event.tradeFeeIn),['0','0','0']);
});

// v25: distinguish the nested platform rate from the total fee rate.
test('output platform fee above its own rate but below total rate blocks entry',async t=>{
  const {result,records,quotes}=await attempt(t,(q,side)=>side==='buy'?{...q,platformFee:{...q.platformFee,amount:'50102'}}:q);
  assert.equal(result.position.status,'NO_ENTRY');assert.equal(result.position.cash,'20000000');
  assert.equal(quotes,1);rejection(records,'buy','50102');
});
test('input platform fee above its own rate cannot close the net position',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='sell'?{...q,platformFee:{...q.platformFee,amount:'49751'}}:q);
  assert.equal(result.position.status,'OPEN_UNVALUED');assert.equal(result.position.inventory,'49750000');
  assert.equal(result.position.closedTrades,0);assert.equal(result.position.netRealizedPnl,null);
  rejection(records,'sell','49751');
});
test('output platform fee above its own rate cannot produce an equity sample',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='mark'?{...outputFee(q,'9020'),platformFee:{amount:'9020',feeBps:10,feeMint:sol}}:q);
  assert.equal(result.mark.status,'MISSING_MARK');assert.equal(result.position.acceptedMarks,0);
  assert.equal(result.position.sampledMaxDrawdownBps,null);assert.equal(result.position.netRealizedPnl,'929000');
  rejection(records,'mark','9020');
});
test('own-rate ceiling accepts consistent different total and platform rates without duplicate debit',async t=>{
  const amounts={buy:'50101',mark:'9019',sell:'11023'};
  const {result,records}=await attempt(t,(q,side)=>({...outputFee(q,amounts[side]),platformFee:{amount:amounts[side],feeBps:10,feeMint:q.outputMint}}));
  assert.equal(result.position.closedTrades,1);assert.equal(result.position.networkFeesBase,'16000');
  assert.equal(result.position.netRealizedPnl,'929000');
  const decisions=records.filter(r=>r.kind==='DECISION');
  assert.deepEqual(decisions.map(r=>r.bridge.costEvidence.providerPlatformFee.amount),Object.values(amounts));
  assert.deepEqual(decisions.map(r=>r.bridge.event.tradeFeeIn),['0','0','0']);
});

import {feeScenario} from '../scripts/solana-paper-fee-scenario.mjs';
test('malformed explicit fee cannot be masked by a zero signature diagnostic',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='buy'?{...q,signatureFeeLamports:0,platformFee:{...q.platformFee,feeMint:sol}}:q);
  const obs=records.find(r=>r.kind==='OBSERVATION'&&r.request.kind==='QUOTE');
  assert.equal(obs.inspection.reason,'PLATFORM_FEE_SCHEMA');
  assert.equal(obs.inspection.evidence.rawBody,obs.receipt.body);
  assert.equal(feeScenario(obs),null);
  assert.equal(result.position.status,'NO_ENTRY');assert.equal(result.position.netRealizedPnl,null);
});
test('valid platform metadata with zero network fees stays diagnostic only',async t=>{
  const {result,records}=await attempt(t,(q,side)=>side==='buy'?{...q,signatureFeeLamports:0,prioritizationFeeLamports:0,rentFeeLamports:0}:q);
  const obs=records.find(r=>r.kind==='OBSERVATION'&&r.request.kind==='QUOTE');
  assert.equal(obs.inspection.reason,'SIGNATURE_FEE_BELOW_MINIMUM');
  const scenario=feeScenario(obs);
  assert.equal(scenario.totalScenarioLamports,'3126880');assert.equal(scenario.fillAllowed,false);
  assert.equal(result.position.closedTrades,0);assert.equal(result.position.netRealizedPnl,null);
});
