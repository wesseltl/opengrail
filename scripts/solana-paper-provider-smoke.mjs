// Independent read-only provider diagnostic; never opens or values a position.
import {lstat,open} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {publicRequest,inspectObservation} from './solana-public-quote-evidence.mjs';
import {fetchReceipt} from './solana-paper-evidence-runner.mjs';
import {feeScenario} from './solana-paper-fee-scenario.mjs';

const SOL='So11111111111111111111111111111111111111112';
const policy=Object.freeze({maxAgeMs:10000,minPoolUsd:10000,maxImpactBps:100});
// Keyless Jupiter is limited to 0.5 requests/s. Wait after receipt, not request.
const REVERSE_DELAY_MS=2100;
export async function runProviderSmoke({path,tokenMint,entryAmount,fetcher=fetch,clock=Date.now,timeoutMs=5000,reverseQuote=false,wait=delay}) {
  if(typeof reverseQuote!=='boolean'||typeof wait!=='function') throw Error('REVERSE_OPTIONS');
  const requests=[publicRequest('POOL',{mint:tokenMint}),publicRequest('QUOTE',{inputMint:SOL,outputMint:tokenMint,amount:entryAmount})];
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>policy.maxAgeMs) throw Error('TIMEOUT');
  const parent=await lstat(dirname(resolve(path)));
  if(!parent.isDirectory()||(parent.mode&0o077)!==0) throw Error('PRIVATE_DIRECTORY_REQUIRED');
  const sourceMode=fetcher===fetch&&clock===Date.now&&(!reverseQuote||wait===delay)?'PUBLIC_READ_ONLY':'INJECTED_FIXTURE_OR_TRANSPORT';
  const journal=await open(path,'wx',0o600);
  let seq=0;
  const append=async record=>{await journal.writeFile(JSON.stringify({seq:++seq,...record})+'\n');await journal.sync();};
  const observations=[];
  const observe=async request=>{
    await append({kind:'REQUEST',request});
    const receipt=await fetchReceipt(request,{fetcher,clock,timeoutMs});
    const inspection=receipt.failure?{status:'REJECTED',reason:receipt.failure,fillAllowed:false}:inspectObservation(request,receipt,policy);
    const networkCostScenario=feeScenario({request,receipt,inspection});
    await append({kind:'OBSERVATION',request,receipt,inspection,networkCostScenario});
    const missingNetworkFees=inspection.networkFees?Object.entries(inspection.networkFees).filter(([,v])=>v===null).map(([k])=>k):null;
    observations.push({provider:request.provider,requestedAt:receipt.requestedAt,receivedAt:receipt.receivedAt,httpStatus:receipt.httpStatus,
      failure:receipt.failure,status:inspection.status,reason:inspection.reason??null,missingNetworkFees,networkCostScenario});
    return {receipt,inspection,networkCostScenario};
  };
  try {
    await append({kind:'START',method:reverseQuote?'solana-provider-smoke-v23':'solana-provider-smoke-v22',sourceMode,policy,timeoutMs,
      ...(reverseQuote?{reverseDelayMs:REVERSE_DELAY_MS,reverseAmountBasis:'RAW_FORWARD_QUOTE_OUTPUT_NOT_INVENTORY'}:{}),qualification:'NONE',fillAllowed:false});
    // Deliberately probe Jupiter even if the pool provider is unavailable. This
    // is connectivity diagnostics only, not the trading engine's admission path.
    await observe(requests[0]);
    const forward=await observe(requests[1]);
    let reverseDiagnostic;
    if(reverseQuote){
      const finish=(status,reason,extra={})=>({status,reason,...extra,amountBasis:'RAW_FORWARD_QUOTE_OUTPUT_NOT_INVENTORY',fillAllowed:false});
      if(!forward.networkCostScenario) reverseDiagnostic=finish('SKIPPED','FORWARD_NOT_ELIGIBLE_FOR_COST_DIAGNOSTIC');
      else {
        // feeScenario is available only for structurally inspected, non-gasless
        // Metis quotes, including the specific v19 signature-fee refusal.
        // Do not turn the diagnostic output into a position or a simulated fill.
        const body=JSON.parse(forward.receipt.body);
        const request=publicRequest('QUOTE',{inputMint:tokenMint,outputMint:SOL,amount:body.outAmount});
        const eligibleAt=forward.receipt.receivedAt+REVERSE_DELAY_MS;
        await wait(REVERSE_DELAY_MS);
        const at=clock();
        if(!Number.isSafeInteger(at)||at<eligibleAt) reverseDiagnostic=finish('SKIPPED','REVERSE_CADENCE_UNVERIFIED');
        else if(at-forward.receipt.receivedAt>policy.maxAgeMs||(body.expireAt!=null&&Date.parse(body.expireAt)<=at))
          reverseDiagnostic=finish('SKIPPED','FORWARD_DIAGNOSTIC_EXPIRED');
        else {
          await append({kind:'REVERSE_INTENT',at,forwardRequestId:body.requestId,amount:request.amount,
            amountBasis:'RAW_FORWARD_QUOTE_OUTPUT_NOT_INVENTORY',fillAllowed:false});
          const reverse=await observe(request);
          const binding={forwardRequestId:body.requestId,amount:request.amount,reverseRequestId:reverse.networkCostScenario?.requestId??null};
          if(!Number.isSafeInteger(reverse.receipt.requestedAt)||reverse.receipt.requestedAt<eligibleAt) reverseDiagnostic=finish('REJECTED','REVERSE_CADENCE_UNVERIFIED',binding);
          else if(reverse.receipt.requestedAt-forward.receipt.receivedAt>policy.maxAgeMs||(body.expireAt!=null&&Date.parse(body.expireAt)<=reverse.receipt.requestedAt))
            reverseDiagnostic=finish('REJECTED','FORWARD_DIAGNOSTIC_EXPIRED',binding);
          else if(!reverse.networkCostScenario) reverseDiagnostic=finish('REJECTED',reverse.inspection.reason??'REVERSE_COST_DIAGNOSTIC_UNAVAILABLE',binding);
          else if(binding.reverseRequestId===binding.forwardRequestId) reverseDiagnostic=finish('REJECTED','REUSED_QUOTE_ID',binding);
          else reverseDiagnostic=finish('OBSERVED_QUOTE_ONLY',null,binding);
        }
      }
      await append({kind:'REVERSE_OUTCOME',reverseDiagnostic});
    }
    const result={sourceMode,observations,...(reverseQuote?{reverseDiagnostic}:{}),qualification:'NONE',fillAllowed:false,closedTrades:0,netRealizedPnl:null};
    await append({kind:'END',result});return result;
  } finally {await journal.close();}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [path,tokenMint,entryAmount,flag]=process.argv.slice(2);
  if(!(process.argv.length===5||(process.argv.length===6&&flag==='--reverse-diagnostic'))){console.error('Usage: node scripts/solana-paper-provider-smoke.mjs NEW_PRIVATE_JOURNAL MINT ENTRY_LAMPORTS [--reverse-diagnostic]');process.exitCode=2;}
  else try {
    const result=await runProviderSmoke({path,tokenMint,entryAmount,reverseQuote:flag==='--reverse-diagnostic'});
    console.log(JSON.stringify(result));
    if(result.observations.some(x=>x.status==='REJECTED'||x.missingNetworkFees?.length)||(result.reverseDiagnostic&&result.reverseDiagnostic.status!=='OBSERVED_QUOTE_ONLY'))process.exitCode=1;
  } catch(error){console.error('SMOKE_INCOMPLETE',error.message);process.exitCode=1;}
}
