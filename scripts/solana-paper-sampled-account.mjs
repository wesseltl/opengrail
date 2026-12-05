// Single private local paper account, one explicit sampled attempt per invocation. No live execution.
import {mkdir,readdir,open,rmdir,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {runPaperAttempt,accessDenied} from './solana-paper-sampled-runner.mjs';
import {replayPaperJournal} from './solana-paper-sampled-replay.mjs';
import {publicRequest} from './solana-public-quote-evidence.mjs';

const MAX_ATTEMPTS=32, MAX_BYTES=8*1024*1024;
const SOL='So11111111111111111111111111111111111111112';
const name=n=>`attempt-${String(n).padStart(3,'0')}.jsonl`;
const blocked=(reason,attempts=0)=>({status:'BLOCKED',reason,attempts,qualification:'NONE'});
async function readBounded(path) {
  const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const stat=await file.stat();
    if(!stat.isFile()||stat.size>MAX_BYTES) throw Error('JOURNAL_FILE');
    const bytes=Buffer.alloc(stat.size+1);
    let total=0;
    while(total<bytes.length) {
      const {bytesRead}=await file.read(bytes,total,bytes.length-total,null);
      if(!bytesRead) break;
      total+=bytesRead;
    }
    if(total!==stat.size) throw Error('JOURNAL_CHANGED');
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,total));
  } finally {await file.close();}
}

// The caller must own an existing empty/private dedicated local directory.
// A retained lock is a quarantine, not a lease; never expire or steal it.
export async function runPaperAccountTick({directory,tokenMint,entryAmount,initialCash,
  fetcher=fetch,clock=Date.now,wait=delay,timeoutMs=10000}) {
  // Refuse before locking or changing retained account evidence.
  if(fetcher===fetch) throw Error('PUBLIC_COST_EVIDENCE_INCOMPLETE');
  publicRequest('QUOTE',{inputMint:SOL,outputMint:tokenMint,amount:entryAmount});
  if(typeof initialCash!=='string'||!/^[1-9][0-9]{0,29}$/.test(initialCash)||BigInt(entryAmount)>BigInt(initialCash)) throw Error('INITIAL_CASH');
  const root=await lstat(directory);
  if(!root.isDirectory()||(root.mode&0o077)!==0) throw Error('PRIVATE_DIRECTORY_REQUIRED');
  const lock=join(directory,'.paper-lock');
  try {await mkdir(lock,{mode:0o700});} catch(error) {
    if(error.code==='EEXIST') return blocked('LOCK_PRESENT');
    throw error;
  }
  let release=true;
  try {
    const files=(await readdir(directory)).filter(x=>x!=='.paper-lock').sort();
    if(files.length>MAX_ATTEMPTS||files.some((x,i)=>x!==name(i+1))) return blocked('ACCOUNT_LAYOUT');
    const mode=fetcher===fetch&&clock===Date.now&&wait===delay?'PUBLIC_QUOTE_MODEL':'INJECTED_FIXTURE_OR_TRANSPORT';
    let cash=initialCash,lastEnd=0,closedTrades=0,firstStart=null;
    let peak=BigInt(initialCash),drawdown=0n,expectedMarks=0,acceptedMarks=0;
    const addRisk=r=>{
      if(r.mark!==null){expectedMarks++;if(r.mark.status==='VALUED_NOT_FILLED') acceptedMarks++;}
      for(const sample of r.position.equitySamples){
        const equity=BigInt(sample.equity);
        if(equity>peak) peak=equity;
        const decline=((peak-equity)*10000n+peak-1n)/peak;
        if(decline>drawdown) drawdown=decline;
      }
    };
    for(const filename of files) {
      let replay,raw;
      try {raw=await readBounded(join(directory,filename));replay=replayPaperJournal(raw); }
      catch {return blocked('UNREADABLE_JOURNAL',files.length);}
      if(replay.status!=='VERIFIED_MODEL_RESULT') return blocked('UNVERIFIED_JOURNAL',files.length);
      const r=replay.result,p=r.position;
      // The exact original entry size is in the verified START, including no-entry attempts.
      const start=JSON.parse(raw.split('\n',1)[0]);
      if(p.initialCash!==cash||p.tokenMint!==tokenMint||start.config.entryAmount!==entryAmount||
         r.sourceMode!==mode||r.startedAt<lastEnd) return blocked('ACCOUNT_CHAIN_MISMATCH',files.length);
      if(p.inventory!=='0'||!['CLOSED','NO_ENTRY'].includes(p.status)) return blocked('UNRESOLVED_POSITION',files.length);
      // A verified access refusal remains a stop even if no position was opened.
      // Do not retry by invoking the account entry point again; preserve all evidence.
      if(raw.trimEnd().split('\n').map(JSON.parse).some(x=>x.kind==='OBSERVATION'&&accessDenied(x.receipt)))
        return blocked('PROVIDER_ACCESS_DENIED',files.length);
      addRisk(r);
      firstStart??=r.startedAt;cash=p.cash;lastEnd=r.endedAt;closedTrades+=p.closedTrades;
    }
    if(files.length===MAX_ATTEMPTS) return blocked('ATTEMPT_LIMIT',files.length);
    if(BigInt(cash)<BigInt(entryAmount)) return blocked('INSUFFICIENT_CASH',files.length);
    const at=clock();
    if(!Number.isSafeInteger(at)||at<lastEnd) return blocked('CLOCK_REGRESSION',files.length);
    const path=join(directory,name(files.length+1));
    release=false; // any uncertain attempt leaves the lock in place for manual review
    await runPaperAttempt({path,tokenMint,entryAmount,initialCash:cash,fetcher,clock,wait,timeoutMs});
    const replay=replayPaperJournal(await readBounded(path));
    if(replay.status!=='VERIFIED_MODEL_RESULT'||replay.result.startedAt<at||
       replay.result.position.initialCash!==cash) return blocked('NEW_JOURNAL_UNVERIFIED',files.length+1);
    const r=replay.result,p=r.position;
    release=true;
    addRisk(r);
    const resolved=p.inventory==='0'&&['CLOSED','NO_ENTRY'].includes(p.status);
    return {status:resolved?'ATTEMPT_RECORDED':'POSITION_QUARANTINED',attempts:files.length+1,
      closedTrades:closedTrades+p.closedTrades,cash:p.cash,inventory:p.inventory,
      netRealizedPnl:resolved?(BigInt(p.cash)-BigInt(initialCash)).toString():null,
      elapsedMs:r.endedAt-(firstStart??r.startedAt),maxDrawdown:null,
      sampledMaxDrawdownBps:acceptedMarks?Number(drawdown):null,
      expectedMarks,acceptedMarks,markCoverage:expectedMarks===0?'NO_OPENED_TRADES':expectedMarks===acceptedMarks?'SAMPLED_ONLY':'INCOMPLETE',
      unit:'SOL_LAMPORTS',benchmark:'UNCHANGED_SOL_RESERVE_NOT_FIAT_CASH',cashBenchmarkPnl:'0',
      qualification:'NONE',result:r};
  } finally {if(release) await rmdir(lock);}
}
