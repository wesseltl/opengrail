// Offline structural/computational verification of a completed v39 diagnostic.
// This does not authenticate provider data, grant fills or validate execution cost.
import {isDeepStrictEqual} from 'node:util';
import {publicRequest,inspectObservation} from './solana-public-quote-evidence.mjs';
import {feeCapRequest,inspectFeeCapReceipt} from './solana-paper-fee-cap-request.mjs';

const SOL='So11111111111111111111111111111111111111112';
const policy=Object.freeze({maxAgeMs:10000,minPoolUsd:10000,maxImpactBps:100});
const sourceMode='INJECTED_FIXTURE_OR_TRANSPORT';
const fail=reason=>{throw Error('FEE_CAP_REPLAY_'+reason);};
function same(actual,expected,reason) {
  if(!isDeepStrictEqual(actual,expected)) fail(reason);
}
function routeIdentity(body) {
  if(typeof body.mode!=='string'||!body.mode) return null;
  const legs=[];
  for(const leg of body.routePlan) {
    const s=leg?.swapInfo;
    if(!s||![s.ammKey,s.inputMint,s.outputMint,s.label].every(v=>typeof v==='string'&&v)||
       (!Number.isInteger(leg.bps)&&!Number.isInteger(leg.percent))) return null;
    legs.push([s.ammKey,s.inputMint,s.outputMint,s.label,leg.bps??null,leg.percent??null]);
  }
  return JSON.stringify([body.router,body.mode,legs]);
}

// Deliberately only accept a complete successful diagnostic series. Stopped or
// interrupted journals are evidence of failure, not replayable successes.
export function replayFeeCapSeries(jsonl) {
  if(typeof jsonl!=='string'||Buffer.byteLength(jsonl,'utf8')>24*1024*1024||!jsonl.endsWith('\n')) fail('BOUND_OR_PARTIAL');
  const lines=jsonl.slice(0,-1).split('\n');
  if(lines.length!==22) fail('RECORD_COUNT');
  const records=lines.map(line=>{
    const record=JSON.parse(line);
    if(JSON.stringify(record)!==line) fail('NONCANONICAL_RECORD');
    return record;
  });
  let index=0,previous=null;
  const consume=(expected,reason)=>same(records[index++],{seq:index,...expected},reason);
  const start=records[0];
  const {tokenMint,timeoutMs}=start??{};
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>policy.maxAgeMs) fail('TIMEOUT');
  const pool=publicRequest('POOL',{mint:tokenMint});
  const input={inputMint:SOL,outputMint:tokenMint,amount:'10000000'};
  consume({kind:'START',method:'solana-fee-cap-series-v39',sourceMode,policy,timeoutMs,cadenceMs:2100,entryAmount:input.amount,tokenMint,qualification:'NONE',fillAllowed:false},'START');
  function observe(request,forward=null) {
    consume({kind:'REQUEST',request,amountBasis:forward?'RAW_FORWARD_QUOTE_OUTPUT_NOT_INVENTORY':null},'REQUEST');
    const receipt=records[index]?.receipt;
    if(!receipt||typeof receipt.body!=='string'||Buffer.byteLength(receipt.body,'utf8')>524288||
       receipt.httpStatus!==200||receipt.failure!==null||!Number.isSafeInteger(receipt.requestedAt)||receipt.requestedAt<0||
       !Number.isSafeInteger(receipt.receivedAt)||receipt.receivedAt<=receipt.requestedAt||
       receipt.receivedAt-receipt.requestedAt>policy.maxAgeMs) fail('RECEIPT');
    same(Object.keys(receipt).sort(),['body','failure','httpStatus','receivedAt','requestedAt'],'RECEIPT_FIELDS');
    if(previous!==null&&receipt.requestedAt-previous<2100) fail('CADENCE');
    if(forward&&(receipt.requestedAt-forward.receivedAt>policy.maxAgeMs||
       (forward.expireAt!=null&&Date.parse(forward.expireAt)<=receipt.requestedAt))) fail('FORWARD_EXPIRED');
    const inspection=request.kind==='POOL'?inspectObservation(request,receipt,policy):inspectFeeCapReceipt(request,{request,receipt},policy);
    consume({kind:'OBSERVATION',request,receipt,inspection},'OBSERVATION');
    previous=receipt.receivedAt;
    return {receipt,inspection};
  }
  if(observe(pool).inspection.status!=='SCREENED_POOL_ONLY') fail('POOL');
  const ids=new Set(),baseline=new Map(),cases=[];
  for(const caseId of ['A','B','C']) {
    let forward=null;
    for(const direction of ['BUY','REVERSE']) {
      const request=feeCapRequest(caseId,direction==='BUY'?input:{inputMint:tokenMint,outputMint:SOL,amount:forward.outAmount});
      const {receipt,inspection}=observe(request,direction==='REVERSE'?forward:null);
      if(inspection.status!=='OBSERVED_QUOTE_ONLY') fail('QUOTE');
      const body=JSON.parse(receipt.body);
      if(ids.has(body.requestId)) fail('REUSED_QUOTE_ID');
      ids.add(body.requestId);
      const route=routeIdentity(body);
      if(caseId==='A') baseline.set(direction,route);
      const control=caseId==='A'?'BASELINE':route===null||baseline.get(direction)===null?'UNVERIFIED_ROUTE_IDENTITY':route===baseline.get(direction)?'SAME_ROUTE_AND_MODE':'ROUTE_OR_MODE_CHANGED';
      const observation={caseId,direction,requestId:body.requestId,control,reportedCombinedLamports:inspection.reportedCombinedLamports,fillAllowed:false};
      consume({kind:'DIAGNOSTIC',...observation},'DIAGNOSTIC');
      cases.push(observation);
      if(direction==='BUY') forward={outAmount:body.outAmount,expireAt:body.expireAt,receivedAt:receipt.receivedAt};
    }
  }
  const result={status:'OBSERVED_QUOTE_SERIES_ONLY',reason:null,cases,sourceMode,qualification:'NONE',completeExecutionCost:false,fillAllowed:false,closedTrades:0,netRealizedPnl:null};
  consume({kind:'END',result},'END');
  if(index!==records.length) fail('TRAILING_RECORDS');
  return {status:'REPLAYED_DIAGNOSTIC_ONLY',providerAuthenticated:false,qualification:'NONE',result};
}
