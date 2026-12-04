// Offline structural replay only: no provider authentication, fills or trading authority.
import {open} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rpcCostRequests,inspectRpcCostEvidence} from './solana-paper-rpc-cost-evidence.mjs';

const MAX_BYTES=4*1024*1024;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const uint=x=>Number.isSafeInteger(x)&&x>=0;
const modes=['PUBLIC_RPC_READ_ONLY','INJECTED_FIXTURE_OR_TRANSPORT'];
const failures=[null,'HTTP_STATUS','JSON','RPC_RESPONSE','BODY_BOUND','HTTP_CACHE_AGE','NO_BODY','TIMEOUT','EAI_AGAIN','ENOTFOUND','ECONNREFUSED','ECONNRESET','TRANSPORT'];
export function replayRpcCostJournal(text) {
  const summary=(status,reason,extra={})=>({status,reason,...extra,providerAuthenticated:false,fillAllowed:false,qualification:'NONE',closedTrades:0,netRealizedPnl:null});
  const bad=reason=>summary('INVALID',reason);
  if(typeof text!=='string'||Buffer.byteLength(text)>MAX_BYTES)return bad('JOURNAL_BOUND');
  const lines=text.split('\n'),tail=lines.pop(),plan=rpcCostRequests(),receipts=[];
  let phase='START',sourceMode=null;
  if(lines.length>10)return bad('RECORD_LIMIT');
  for(const [i,line] of lines.entries()) {
    let row;
    try {row=JSON.parse(line);} catch {return bad('JSON');}
    if(!row||JSON.stringify(row)!==line||row.seq!==i+1)return bad('RECORD_ENCODING');
    const seq=i+1,request=plan[receipts.length];
    if(phase==='START') {
      sourceMode=row.sourceMode;
      if(!modes.includes(sourceMode)||!same(row,{seq,kind:'START',method:'solana-rpc-cost-collector-v1',sourceMode,timeoutMs:2000,fillAllowed:false}))return bad('START');
      phase='REQUEST';
    } else if(phase==='REQUEST') {
      if(!same(row,{seq,kind:'REQUEST',request}))return bad('REQUEST');
      phase='RECEIPT';
    } else if(phase==='RECEIPT') {
      const r=row.receipt;
      if(!r||!same(r.request,request)||!uint(r.requestedAt)||!uint(r.receivedAt)||
        !(r.httpStatus===null||(uint(r.httpStatus)&&r.httpStatus>=100&&r.httpStatus<=599))||
        ![null,0].includes(r.cacheAgeSeconds)||typeof r.body!=='string'||Buffer.byteLength(r.body)>65536||!failures.includes(r.failure)||
        !same(row,{seq,kind:'RECEIPT',receipt:{request,requestedAt:r.requestedAt,receivedAt:r.receivedAt,httpStatus:r.httpStatus,cacheAgeSeconds:r.cacheAgeSeconds,body:r.body,failure:r.failure}}))return bad('RECEIPT');
      receipts.push(r);
      phase=r.failure!==null||receipts.length===4?'END':'REQUEST';
    } else if(phase==='END') {
      const evaluatedAt=row.result?.evaluatedAt;
      if(!uint(evaluatedAt))return bad('EVALUATED_AT');
      const inspection=receipts.length===4?inspectRpcCostEvidence(receipts,evaluatedAt):
        {status:'REJECTED',reason:receipts.at(-1)?.failure??'INCOMPLETE',fillAllowed:false,completeExecutionCost:false};
      const result={sourceMode,receiptCount:receipts.length,evaluatedAt,inspection,qualification:'NONE',fillAllowed:false,closedTrades:0,netRealizedPnl:null};
      if(!same(row,{seq,kind:'END',result}))return bad('RESULT_MISMATCH');
      if(seq!==lines.length||tail!=='')return bad('AFTER_END');
      return summary('REPLAY_MATCH',null,{declaredSourceMode:sourceMode,receiptCount:receipts.length,inspectionStatus:inspection.status,inspectionReason:inspection.reason??null,evaluatedAt});
    }
  }
  return summary('INCOMPLETE','MISSING_END',{declaredSourceMode:sourceMode,receiptCount:receipts.length,partialLine:tail!==''});
}
export async function replayRpcCostFile(path) {
  const file=await open(path,'r');
  try {
    if(!(await file.stat()).isFile())throw Error('REGULAR_FILE_REQUIRED');
    const buffer=Buffer.alloc(MAX_BYTES+1);let offset=0;
    while(offset<buffer.length){const {bytesRead}=await file.read(buffer,offset,buffer.length-offset,null);if(!bytesRead)break;offset+=bytesRead;}
    if(offset>MAX_BYTES)throw Error('JOURNAL_BOUND');
    return replayRpcCostJournal(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buffer.subarray(0,offset)));
  } finally {await file.close();}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  if(process.argv.length!==3){console.error('Usage: node scripts/solana-paper-rpc-cost-replay.mjs JOURNAL');process.exitCode=2;}
  else try {const result=await replayRpcCostFile(process.argv[2]);console.log(JSON.stringify(result));if(result.status!=='REPLAY_MATCH'||result.inspectionStatus==='REJECTED')process.exitCode=1;}
  catch(e){console.error('RPC_REPLAY_UNVERIFIED',e.message);process.exitCode=1;}
}
