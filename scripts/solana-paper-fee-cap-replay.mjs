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
  return replay(jsonl,false);
}

// Reconstruct a terminal observed refusal as well as a completed series. A
// timing stop without a retained receipt is not independently reconstructible.
export function replayFeeCapOutcome(jsonl) {
  return replay(jsonl,true);
}

function replay(jsonl,allowStopped) {
  if(typeof jsonl!=='string'||Buffer.byteLength(jsonl,'utf8')>24*1024*1024||!jsonl.endsWith('\n')) fail('BOUND_OR_PARTIAL');
  const lines=jsonl.slice(0,-1).split('\n');
  if(allowStopped?(lines.length<4||lines.length>22):lines.length!==22) fail('RECORD_COUNT');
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
  const ids=new Set(),baseline=new Map(),cases=[];
  function finish(status,reason) {
    const result={status,reason,cases,sourceMode,qualification:'NONE',completeExecutionCost:false,fillAllowed:false,closedTrades:0,netRealizedPnl:null};
    consume({kind:'END',result},'END');
    if(index!==records.length) fail('TRAILING_RECORDS');
    return {status:status==='STOPPED'?'REPLAYED_STOP_ONLY':'REPLAYED_DIAGNOSTIC_ONLY',providerAuthenticated:false,qualification:'NONE',result};
  }
  function stop(reason,legacyReason) {
    if(!allowStopped) fail(legacyReason);
    return finish('STOPPED',reason);
  }
  function observe(request,forward=null) {
    consume({kind:'REQUEST',request,amountBasis:forward?'RAW_FORWARD_QUOTE_OUTPUT_NOT_INVENTORY':null},'REQUEST');
    const receipt=records[index]?.receipt;
    if(!receipt||typeof receipt.body!=='string'||Buffer.byteLength(receipt.body,'utf8')>524288||
       !Number.isSafeInteger(receipt.requestedAt)||receipt.requestedAt<0||
       !Number.isSafeInteger(receipt.receivedAt)||receipt.receivedAt<receipt.requestedAt) fail('RECEIPT');
    const normal=receipt.httpStatus===200&&receipt.failure===null&&receipt.receivedAt>receipt.requestedAt&&
       receipt.receivedAt-receipt.requestedAt<=policy.maxAgeMs;
    if(!allowStopped&&!normal) fail('RECEIPT');
    const fields=['body','failure','httpStatus','receivedAt','requestedAt'];
    if(allowStopped) {
      const failures=[null,'HTTP_CACHE_AGE','BODY_BOUND','TIMEOUT','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','TRANSPORT'];
      if(!failures.includes(receipt.failure)||!(receipt.httpStatus===null||
        (Number.isInteger(receipt.httpStatus)&&receipt.httpStatus>=100&&receipt.httpStatus<=599))||
        (receipt.failure!==null&&receipt.body!=='')||(receipt.httpStatus===null&&receipt.failure===null)) fail('RECEIPT');
      if(receipt.failure==='HTTP_CACHE_AGE') {
        fields.push('cacheAgeSeconds');
        if(receipt.httpStatus!==200||!(receipt.cacheAgeSeconds===null||
          (Number.isSafeInteger(receipt.cacheAgeSeconds)&&receipt.cacheAgeSeconds>0))) fail('RECEIPT');
      }
    }
    same(Object.keys(receipt).sort(),fields.sort(),'RECEIPT_FIELDS');
    if(previous!==null&&receipt.requestedAt-previous<2100) fail('CADENCE');
    if(forward&&(receipt.requestedAt-forward.receivedAt>policy.maxAgeMs||
       (forward.expireAt!=null&&Date.parse(forward.expireAt)<=receipt.requestedAt))) fail('FORWARD_EXPIRED');
    const inspection=request.kind==='POOL'
      ?([401,403,429].includes(receipt.httpStatus)?{status:'STOP',reason:'PROVIDER_ACCESS_OR_RATE_LIMIT'}:receipt.failure?{status:'REJECTED',reason:receipt.failure}:inspectObservation(request,receipt,policy))
      :inspectFeeCapReceipt(request,{request,receipt},policy);
    consume({kind:'OBSERVATION',request,receipt,inspection},'OBSERVATION');
    previous=receipt.receivedAt;
    return {receipt,inspection};
  }
  const screened=observe(pool).inspection;
  if(screened.status!=='SCREENED_POOL_ONLY') return stop(screened.reason,'POOL');
  for(const caseId of ['A','B','C']) {
    let forward=null;
    for(const direction of ['BUY','REVERSE']) {
      const request=feeCapRequest(caseId,direction==='BUY'?input:{inputMint:tokenMint,outputMint:SOL,amount:forward.outAmount});
      const {receipt,inspection}=observe(request,direction==='REVERSE'?forward:null);
      if(inspection.status!=='OBSERVED_QUOTE_ONLY') return stop(inspection.reason,'QUOTE');
      const body=JSON.parse(receipt.body);
      if(ids.has(body.requestId)) return stop('REUSED_QUOTE_ID','REUSED_QUOTE_ID');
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
  return finish('OBSERVED_QUOTE_SERIES_ONLY',null);
}
