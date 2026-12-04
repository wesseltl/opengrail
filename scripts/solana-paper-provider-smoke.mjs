// Independent read-only provider diagnostic; never opens or values a position.
import {lstat,open} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {publicRequest,inspectObservation} from './solana-public-quote-evidence.mjs';
import {fetchReceipt} from './solana-paper-evidence-runner.mjs';
import {feeScenario} from './solana-paper-fee-scenario.mjs';

const SOL='So11111111111111111111111111111111111111112';
const policy=Object.freeze({maxAgeMs:10000,minPoolUsd:10000,maxImpactBps:100});
export async function runProviderSmoke({path,tokenMint,entryAmount,fetcher=fetch,clock=Date.now,timeoutMs=5000}) {
  const requests=[publicRequest('POOL',{mint:tokenMint}),publicRequest('QUOTE',{inputMint:SOL,outputMint:tokenMint,amount:entryAmount})];
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>policy.maxAgeMs) throw Error('TIMEOUT');
  const parent=await lstat(dirname(resolve(path)));
  if(!parent.isDirectory()||(parent.mode&0o077)!==0) throw Error('PRIVATE_DIRECTORY_REQUIRED');
  const sourceMode=fetcher===fetch&&clock===Date.now?'PUBLIC_READ_ONLY':'INJECTED_FIXTURE_OR_TRANSPORT';
  const journal=await open(path,'wx',0o600);
  let seq=0;
  const append=async record=>{await journal.writeFile(JSON.stringify({seq:++seq,...record})+'\n');await journal.sync();};
  const observations=[];
  try {
    await append({kind:'START',method:'solana-provider-smoke-v22',sourceMode,policy,timeoutMs,qualification:'NONE',fillAllowed:false});
    // Deliberately probe Jupiter even if the pool provider is unavailable. This
    // is connectivity diagnostics only, not the trading engine's admission path.
    for(const request of requests) {
      await append({kind:'REQUEST',request});
      const receipt=await fetchReceipt(request,{fetcher,clock,timeoutMs});
      const inspection=receipt.failure?{status:'REJECTED',reason:receipt.failure,fillAllowed:false}:inspectObservation(request,receipt,policy);
      const networkCostScenario=feeScenario({request,receipt,inspection});
      await append({kind:'OBSERVATION',request,receipt,inspection,networkCostScenario});
      const missingNetworkFees=inspection.networkFees?Object.entries(inspection.networkFees).filter(([,v])=>v===null).map(([k])=>k):null;
      observations.push({provider:request.provider,requestedAt:receipt.requestedAt,receivedAt:receipt.receivedAt,httpStatus:receipt.httpStatus,
        failure:receipt.failure,status:inspection.status,reason:inspection.reason??null,missingNetworkFees,networkCostScenario});
    }
    const result={sourceMode,observations,qualification:'NONE',fillAllowed:false,closedTrades:0,netRealizedPnl:null};
    await append({kind:'END',result});return result;
  } finally {await journal.close();}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [path,tokenMint,entryAmount]=process.argv.slice(2);
  if(process.argv.length!==5){console.error('Usage: node scripts/solana-paper-provider-smoke.mjs NEW_PRIVATE_JOURNAL MINT ENTRY_LAMPORTS');process.exitCode=2;}
  else try {
    const result=await runProviderSmoke({path,tokenMint,entryAmount});
    console.log(JSON.stringify(result));
    if(result.observations.some(x=>x.status==='REJECTED'||x.missingNetworkFees?.length))process.exitCode=1;
  } catch(error){console.error('SMOKE_INCOMPLETE',error.message);process.exitCode=1;}
}
