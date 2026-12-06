import {test} from 'node:test';
import assert from 'node:assert/strict';
import {feeCapRequest,assertFeeCapRequest,inspectFeeCapReceipt} from '../scripts/solana-paper-fee-cap-request.mjs';
import {publicRequest,inspectObservation} from '../scripts/solana-public-quote-evidence.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112';
const input={inputMint:sol,outputMint:token,amount:'10000000'};
const policy={maxAgeMs:10000,minPoolUsd:10000,maxImpactBps:100};
const quote={inputMint:sol,outputMint:token,inAmount:input.amount,outAmount:'50000000',otherAmountThreshold:'49000000',
  swapMode:'ExactIn',transaction:null,requestId:'synthetic',routePlan:[{}],priceImpact:0.2,feeMint:token,feeBps:20,
  router:'metis',gasless:false,signatureFeeLamports:0,prioritizationFeeLamports:150000,rentFeeLamports:0};
const bound=(request,body=quote,overrides={})=>({request,receipt:{requestedAt:1000,receivedAt:1001,httpStatus:200,body:JSON.stringify(body),failure:null,...overrides}});
const inspect=(request,body,overrides)=>inspectFeeCapReceipt(request,bound(request,body,overrides),policy);

test('exact fixed requests in both directions; A remains identical to plain URL',()=>{
  const a=feeCapRequest('A',input),b=feeCapRequest('B',input),c=feeCapRequest('C',{inputMint:token,outputMint:sol,amount:quote.outAmount});
  assert.equal(a.url,publicRequest('QUOTE',input).url);
  assert.equal(b.url,a.url+'&priorityFeeLamports=140000&jitoTipLamports=10000&broadcastFeeType=maxCap');
  assert.equal(c.url,publicRequest('QUOTE',{inputMint:token,outputMint:sol,amount:quote.outAmount}).url+'&priorityFeeLamports=140000&jitoTipLamports=10000&broadcastFeeType=exactFee');
  for(const r of [a,b,c]){assert.deepEqual(assertFeeCapRequest(r),r);assert.equal(new URL(r.url).searchParams.has('taker'),false);}
});
test('reject unknown options, altered URLs, amounts, version and cross-case receipts',()=>{
  const a=feeCapRequest('A',input),b=feeCapRequest('B',input);
  assert.throws(()=>feeCapRequest('D',input),/FEE_CAP_CASE/);
  assert.throws(()=>feeCapRequest('B',{...input,taker:token}),/FEE_CAP_INPUT/);
  for(const r of [{...b,url:b.url+'&taker='+token},{...b,version:'other'},{...b,base:{...b.base,amount:'1'}},{...b,caseId:'C'}])
    assert.throws(()=>assertFeeCapRequest(r),/FEE_CAP_REQUEST_BINDING/);
  assert.throws(()=>inspectFeeCapReceipt(b,bound(a),policy),/FEE_CAP_RECEIPT_BINDING/);
});
test('exact combined cost cannot be inferred from zero, missing, or below-request response',()=>{
  const c=feeCapRequest('C',input);
  for(const amount of [0,149999])assert.equal(inspect(c,{...quote,prioritizationFeeLamports:amount}).reason,'EXACT_COMBINED_BELOW_REQUESTED');
  for(const amount of [undefined,null,-1,1.5])assert.equal(inspect(c,{...quote,prioritizationFeeLamports:amount}).reason,'COMBINED_COST_UNAVAILABLE');
  const r=inspect(c,quote);assert.equal(r.status,'OBSERVED_QUOTE_ONLY');assert.equal(r.reportedCombinedLamports,'150000');
  assert.equal(r.baseInspectionReason,'SIGNATURE_FEE_BELOW_MINIMUM');assert.equal(r.completeExecutionCost,false);assert.equal(r.fillAllowed,false);assert.equal(r.netRealizedPnl,null);
  assert.equal(inspectObservation(c.base,bound(c).receipt,policy).reason,'SIGNATURE_FEE_BELOW_MINIMUM');
});
test('maxCap zero is an observation, not cost coverage; no duplicate tip arithmetic',()=>{
  const b=feeCapRequest('B',input),r=inspect(b,{...quote,prioritizationFeeLamports:0});
  assert.equal(r.status,'OBSERVED_QUOTE_ONLY');assert.equal(r.reportedCombinedLamports,'0');assert.equal(r.completeExecutionCost,false);
  assert.equal(inspect(b,{...quote,prioritizationFeeLamports:160000}).reportedCombinedLamports,'160000');
});
test('refuse transaction, payer, stale receipt, different route and wrong reverse amount',()=>{
  const c=feeCapRequest('C',input);
  assert.equal(inspect(c,{...quote,transaction:'synthetic'}).reason,'NOT_QUOTE_ONLY');
  assert.equal(inspect(c,{...quote,signatureFeePayer:token}).reason,'UNBOUND_FEE_PAYER');
  assert.equal(inspect(c,quote,{receivedAt:12000}).reason,'RECEIPT_TIME');
  assert.equal(inspect(c,{...quote,router:'other'}).reason,'UNSUPPORTED_ROUTE');
  const reverse=feeCapRequest('C',{inputMint:token,outputMint:sol,amount:quote.outAmount});
  const body={...quote,inputMint:token,outputMint:sol,inAmount:'49999999',feeMint:sol};
  assert.equal(inspect(reverse,body).reason,'EXACT_INPUT');
});
test('provider denial and rate limit are terminal outcomes, including body read failure',()=>{
  const b=feeCapRequest('B',input);
  for(const httpStatus of [401,403,429]){const r=inspect(b,{}, {httpStatus,failure:'TRANSPORT'});assert.equal(r.status,'STOP');assert.equal(r.fillAllowed,false);}
  assert.equal(inspect(b,{}, {httpStatus:null,failure:'EAI_AGAIN'}).reason,'EAI_AGAIN');
});
