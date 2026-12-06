// Fixture/injected diagnostic only. No public trial, inventory or fill authority.
import {lstat,open} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {publicRequest,inspectObservation} from './solana-public-quote-evidence.mjs';
import {feeCapRequest,inspectFeeCapReceipt} from './solana-paper-fee-cap-request.mjs';
import {fetchReceipt,fetchFeeCapReceipt} from './solana-paper-evidence-runner.mjs';

const SOL='So11111111111111111111111111111111111111112';
const ENTRY='10000000', CADENCE=2100;
const policy=Object.freeze({maxAgeMs:10000,minPoolUsd:10000,maxImpactBps:100});
// Compare route identity, not asynchronous amounts or prices. Missing identity
// cannot establish a controlled comparison; mode changes also invalidate it.
function routeIdentity(body) {
  if(typeof body.mode!=='string'||!body.mode) return null;
  const legs=body.routePlan.map(leg=>{
    const {swapInfo:s,bps,percent}=leg??{};
    if(!s||![s.ammKey,s.inputMint,s.outputMint,s.label].every(v=>typeof v==='string'&&v)) return null;
    if(!Number.isInteger(bps)&&!Number.isInteger(percent)) return null;
    return [s.ammKey,s.inputMint,s.outputMint,s.label,bps??null,percent??null];
  });
  return legs.some(x=>x===null)?null:JSON.stringify([body.router,body.mode,legs]);
}

export async function runFeeCapSeries({path,tokenMint,fetcher,clock,wait,timeoutMs=5000}) {
  if(typeof fetcher!=='function'||fetcher===fetch) throw Error('FEE_CAP_PUBLIC_TRANSPORT_DISABLED');
  if(typeof clock!=='function'||typeof wait!=='function') throw Error('FEE_CAP_TIMING');
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>policy.maxAgeMs) throw Error('TIMEOUT');
  const pool=publicRequest('POOL',{mint:tokenMint});
  const input={inputMint:SOL,outputMint:tokenMint,amount:ENTRY};
  feeCapRequest('A',input);
  const parent=await lstat(dirname(resolve(path)));
  if(!parent.isDirectory()||(parent.mode&0o077)!==0) throw Error('PRIVATE_DIRECTORY_REQUIRED');
  const journal=await open(path,'wx',0o600);
  let seq=0,previous=null,lastAt=-1;
  const ids=new Set(),cases=[],baseline=new Map();
  const append=async record=>{await journal.writeFile(JSON.stringify({seq:++seq,...record})+'\n');await journal.sync();};
  const now=()=>{const at=clock();if(!Number.isSafeInteger(at)||at<0||at<lastAt) throw Error('SERIES_CLOCK');lastAt=at;return at;};
  const finish=async (status,reason)=>{
    const result={status,reason,cases,sourceMode:'INJECTED_FIXTURE_OR_TRANSPORT',qualification:'NONE',completeExecutionCost:false,fillAllowed:false,closedTrades:0,netRealizedPnl:null};
    await append({kind:'END',result});return result;
  };
  const observe=async (request,forward=null)=>{
    if(previous!==null) await wait(CADENCE);
    await append({kind:'REQUEST',request,amountBasis:forward?'RAW_FORWARD_QUOTE_OUTPUT_NOT_INVENTORY':null});
    let first=true;
    const checkedClock=()=>{
      const at=now();
      if(first){first=false;
        if(previous!==null&&at-previous<CADENCE) throw Error('SERIES_CADENCE');
        if(forward&&(at-forward.receivedAt>policy.maxAgeMs||(forward.expireAt!=null&&Date.parse(forward.expireAt)<=at))) throw Error('FORWARD_DIAGNOSTIC_EXPIRED');
      }
      return at;
    };
    const options={fetcher,clock:checkedClock,timeoutMs};
    const bound=request.kind==='POOL'?{request,receipt:await fetchReceipt(request,options)}:await fetchFeeCapReceipt(request,options);
    const receipt=bound.receipt;previous=receipt.receivedAt;
    const inspection=request.kind==='POOL'
      ?([401,403,429].includes(receipt.httpStatus)?{status:'STOP',reason:'PROVIDER_ACCESS_OR_RATE_LIMIT'}:receipt.failure?{status:'REJECTED',reason:receipt.failure}:inspectObservation(request,receipt,policy))
      :inspectFeeCapReceipt(request,bound,policy);
    await append({kind:'OBSERVATION',request,receipt,inspection});
    return {receipt,inspection};
  };
  try {
    await append({kind:'START',method:'solana-fee-cap-series-v39',sourceMode:'INJECTED_FIXTURE_OR_TRANSPORT',policy,timeoutMs,cadenceMs:CADENCE,entryAmount:ENTRY,tokenMint,qualification:'NONE',fillAllowed:false});
    const screened=await observe(pool);
    if(screened.inspection.status!=='SCREENED_POOL_ONLY') return await finish('STOPPED',screened.inspection.reason);
    for(const caseId of ['A','B','C']) {
      let forward=null;
      for(const direction of ['BUY','REVERSE']) {
        const request=feeCapRequest(caseId,direction==='BUY'?input:{inputMint:tokenMint,outputMint:SOL,amount:forward.outAmount});
        const {receipt,inspection}=await observe(request,direction==='REVERSE'?forward:null);
        if(inspection.status!=='OBSERVED_QUOTE_ONLY') return await finish('STOPPED',inspection.reason);
        const body=JSON.parse(receipt.body);
        if(ids.has(body.requestId)) return await finish('STOPPED','REUSED_QUOTE_ID');
        ids.add(body.requestId);
        const route=routeIdentity(body);
        if(caseId==='A') baseline.set(direction,route);
        const control=caseId==='A'?'BASELINE':route===null||baseline.get(direction)===null?'UNVERIFIED_ROUTE_IDENTITY':route===baseline.get(direction)?'SAME_ROUTE_AND_MODE':'ROUTE_OR_MODE_CHANGED';
        const observation={caseId,direction,requestId:body.requestId,control,reportedCombinedLamports:inspection.reportedCombinedLamports,fillAllowed:false};
        await append({kind:'DIAGNOSTIC',...observation});cases.push(observation);
        if(direction==='BUY') forward={outAmount:body.outAmount,expireAt:body.expireAt,receivedAt:receipt.receivedAt};
      }
    }
    return await finish('OBSERVED_QUOTE_SERIES_ONLY',null);
  } catch(error) {
    if(['SERIES_CLOCK','SERIES_CADENCE','FORWARD_DIAGNOSTIC_EXPIRED'].includes(error.message)) return await finish('STOPPED',error.message);
    throw error; // Leave incomplete journals unqualified; never resume/overwrite.
  } finally {await journal.close();}
}
