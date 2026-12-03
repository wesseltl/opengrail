import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSolanaRoundTrip} from '../scripts/solana-paper-roundtrip.mjs';
const baseMint = '1'.repeat(32), tokenMint = '1'.repeat(31)+'2';
const config = {baseMint,tokenMint,initialCash:'10000',entryAmount:'4000',startAt:1000,endAt:10000,maxAgeMs:1000,maxImpactBps:300,slippageBps:100};
const buy = {side:'BUY',intentAt:1100,observedAt:1200,receivedAt:1300,inputMint:baseMint,outputMint:tokenMint,inAmount:'4000',outAmount:'1000',minOutAmount:'980',liquidityCapIn:'5000',networkFeeBase:'10',tradeFeeIn:'12',impactBps:100,routeAvailable:true};
const mark = {side:'MARK',intentAt:2000,observedAt:2100,receivedAt:2200,inputMint:tokenMint,outputMint:baseMint,inAmount:'990',outAmount:'3000',minOutAmount:'2900',liquidityCapIn:'1000',networkFeeBase:'10',tradeFeeIn:'3',impactBps:200,routeAvailable:true};
const sell = {...mark,side:'SELL',intentAt:3000,observedAt:3100,receivedAt:3200,outAmount:'4500',minOutAmount:'4400'};
test('marks measure cost-adjusted loss without touching the actual inventory or fees',()=>{
  const r=evaluateSolanaRoundTrip(config,[buy,mark]);
  assert.equal(r.cash,'5990'); assert.equal(r.inventory,'990'); assert.equal(r.networkFeesBase,'10');
  assert.equal(r.closedTrades,0); assert.equal(r.netRealizedPnl,null); assert.equal(r.audit[1].status,'VALUED_NOT_FILLED');
  assert.equal(r.equitySamples[1].equity,'8950'); assert.equal(r.sampledMaxDrawdownBps,1050);
  assert.equal(r.maxDrawdown,null); assert.equal(r.markCoverage,'SAMPLED_ONLY');
});
test('profitable close does not erase the earlier sampled loss',()=>{
  const r=evaluateSolanaRoundTrip(config,[buy,mark,sell]);
  assert.equal(r.cash,'10435'); assert.equal(r.netRealizedPnl,'435'); assert.equal(r.closedTrades,1);
  assert.equal(r.networkFeesBase,'20'); assert.equal(r.sampledMaxDrawdownBps,1050);
});
test('drawdown uses the observed high-water mark, not initial cash',()=>{
  const high={...mark,outAmount:'6000',minOutAmount:'5900'};
  const low={...mark,intentAt:2400,observedAt:2500,receivedAt:2600};
  const r=evaluateSolanaRoundTrip(config,[buy,high,low,sell]);
  assert.equal(r.equitySamples[1].equity,'11920'); assert.equal(r.sampledMaxDrawdownBps,2492);
});
test('unavailable, stale, wrong mint and insufficient-liquidity marks never invent equity',()=>{
  for(const bad of [{routeAvailable:false},{observedAt:1999},{inputMint:baseMint},{liquidityCapIn:'989'},{minOutAmount:'2999'}]){
    const r=evaluateSolanaRoundTrip(config,[buy,{...mark,...bad},sell]);
    assert.equal(r.rejectedMarks,1); assert.equal(r.acceptedMarks,0); assert.equal(r.markCoverage,'INCOMPLETE');
    assert.equal(r.sampledMaxDrawdownBps,null); assert.equal(r.equitySamples.length,2); assert.equal(r.closedTrades,1);
  }
});
test('a rejected mark stays visible when another mark succeeds',()=>{
  const bad={...mark,routeAvailable:false,intentAt:1400,observedAt:1500,receivedAt:1600};
  const r=evaluateSolanaRoundTrip(config,[buy,bad,mark,sell]);
  assert.equal(r.rejectedMarks,1); assert.equal(r.acceptedMarks,1); assert.equal(r.markCoverage,'INCOMPLETE');
  assert.equal(r.sampledMaxDrawdownBps,1050); assert.equal(r.maxDrawdown,null);
});
test('marks require open inventory, sufficient cash for fees, and increasing receipts',()=>{
  const before=evaluateSolanaRoundTrip(config,[{...mark,intentAt:1050,observedAt:1100,receivedAt:1200},buy]);
  assert.equal(before.acceptedMarks,0); assert.equal(before.audit[0].code,'POSITION_STATE');
  const broke=evaluateSolanaRoundTrip({...config,initialCash:'4010'},[buy,mark]);
  assert.equal(broke.acceptedMarks,0); assert.equal(broke.audit[1].code,'CASH_LIMIT');
  const dup=evaluateSolanaRoundTrip(config,[buy,mark,mark,sell]);
  assert.equal(dup.acceptedMarks,1); assert.equal(dup.audit[2].code,'RECEIPT_ORDER');
  const after=evaluateSolanaRoundTrip(config,[buy,sell,{...mark,intentAt:3300,observedAt:3400,receivedAt:3500}]);
  assert.equal(after.acceptedMarks,0); assert.equal(after.audit[2].code,'POSITION_STATE');
});
