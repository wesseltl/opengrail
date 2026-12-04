// Fixed read-only RPC diagnostics. Never call this from fill admission.
import {lstat,open} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rpcCostRequests,inspectRpcCostEvidence} from './solana-paper-rpc-cost-evidence.mjs';

const MAX_BYTES=65536, TIMEOUT_MS=2000;
export async function collectRpcCostEvidence({path,fetcher=fetch,clock=Date.now}) {
  const parent=await lstat(dirname(resolve(path)));
  if(!parent.isDirectory()||(parent.mode&0o077)!==0) throw Error('PRIVATE_DIRECTORY_REQUIRED');
  const file=await open(path,'wx',0o600);
  const receipts=[];
  const sourceMode=fetcher===fetch&&clock===Date.now?'PUBLIC_RPC_READ_ONLY':'INJECTED_FIXTURE_OR_TRANSPORT';
  let seq=0;
  const append=async record=>{await file.writeFile(JSON.stringify({seq:++seq,...record})+'\n');await file.sync();};
  try {
    await append({kind:'START',method:'solana-rpc-cost-collector-v1',sourceMode,timeoutMs:TIMEOUT_MS,fillAllowed:false});
    for(const request of rpcCostRequests()) {
      await append({kind:'REQUEST',request});
      const {endpoint,...payload}=request;
      const requestedAt=clock(),signal=AbortSignal.timeout(TIMEOUT_MS);
      let httpStatus=null,cacheAgeSeconds=null,body='',failure=null;
      try {
        const response=await fetcher(endpoint,{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',signal,
          headers:{accept:'application/json','content-type':'application/json'},body:JSON.stringify(payload)});
        httpStatus=response.status;
        const age=response.headers.get('age');
        if(age!==null) {
          if(!/^0+$/.test(age)) {if(response.body) void response.body.cancel().catch(()=>{});throw Error('HTTP_CACHE_AGE');}
          cacheAgeSeconds=0;
        }
        if(!response.body) throw Error('NO_BODY');
        const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
        let bytes=0;
        try {
          for(;;) {
            const {done,value}=await reader.read();if(done)break;
            bytes+=value.byteLength;if(bytes>MAX_BYTES)throw Error('BODY_BOUND');
            body+=decoder.decode(value,{stream:true});
          }
          body+=decoder.decode();
        } catch(e) {void reader.cancel().catch(()=>{});throw e;} finally {reader.releaseLock();}
        if(httpStatus!==200) failure='HTTP_STATUS';
        else {
          let parsed;
          try {parsed=JSON.parse(body);} catch {failure='JSON';}
          if(!failure&&(!parsed||parsed.jsonrpc!=='2.0'||parsed.id!==request.id||Object.hasOwn(parsed,'error')||!Object.hasOwn(parsed,'result')))failure='RPC_RESPONSE';
        }
      } catch(e) {
        const code=e?.cause?.code;
        failure=['BODY_BOUND','HTTP_CACHE_AGE','NO_BODY'].includes(e?.message)?e.message:signal.aborted?'TIMEOUT':
          ['EAI_AGAIN','ENOTFOUND','ECONNREFUSED','ECONNRESET'].includes(code)?code:'TRANSPORT';
        body='';
      }
      const receipt={request,requestedAt,receivedAt:clock(),httpStatus,cacheAgeSeconds,body,failure};
      receipts.push(receipt);await append({kind:'RECEIPT',receipt});
      if(failure)break; // no retries, redirects, provider substitution or subsequent calls
    }
    const evaluatedAt=clock();
    const inspection=receipts.length===4?inspectRpcCostEvidence(receipts,evaluatedAt):
      {status:'REJECTED',reason:receipts.at(-1)?.failure??'INCOMPLETE',fillAllowed:false,completeExecutionCost:false};
    const result={sourceMode,receiptCount:receipts.length,evaluatedAt,inspection,qualification:'NONE',fillAllowed:false,closedTrades:0,netRealizedPnl:null};
    await append({kind:'END',result});return result;
  } finally {await file.close();}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  if(process.argv.length!==3){console.error('Usage: node scripts/solana-paper-rpc-cost-collector.mjs NEW_PRIVATE_JOURNAL');process.exitCode=2;}
  else try {
    const result=await collectRpcCostEvidence({path:process.argv[2]});
    console.log(JSON.stringify(result));if(result.inspection.status==='REJECTED')process.exitCode=1;
  } catch(e){console.error('RPC_DIAGNOSTIC_INCOMPLETE',e.message);process.exitCode=1;}
}
