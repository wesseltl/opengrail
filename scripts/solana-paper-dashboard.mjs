// Read-only local dashboard projection. Never starts a worker or claims liveness.
import {lstat,readdir,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual as same} from 'node:util';
import {replayPaperJournal} from './solana-paper-sampled-replay.mjs';
import {publicRequest} from './solana-public-quote-evidence.mjs';

const SOL='So11111111111111111111111111111111111111112';
const MAX=8*1024*1024, RESERVE=180000;
const modes=['PUBLIC_QUOTE_MODEL','INJECTED_FIXTURE_OR_TRANSPORT'];
const name=n=>`attempt-${String(n).padStart(3,'0')}.jsonl`;
const check=(ok)=>{if(!ok) throw Error('EVIDENCE_MISMATCH');};
const time=t=>Number.isSafeInteger(t)&&t>=0;
const unavailable=status=>({status,liveness:'UNKNOWN',qualification:'NONE',metrics:null,attempts:null});
async function privateDir(path) {
  const s=await lstat(path);check(s.isDirectory()&&(s.mode&0o077)===0);
}
async function read(path) {
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const s=await f.stat();check(s.isFile()&&s.nlink===1&&(s.mode&0o077)===0&&s.size<=MAX);
    const bytes=Buffer.alloc(s.size+1);let n=0;
    while(n<bytes.length){const {bytesRead}=await f.read(bytes,n,bytes.length-n,null);if(!bytesRead)break;n+=bytesRead;}
    const after=await f.stat();check(n===s.size&&after.size===s.size&&after.mtimeMs===s.mtimeMs&&after.ctimeMs===s.ctimeMs);
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,n));
  } finally {await f.close();}
}

// Only a complete, correlated terminal snapshot gets financial totals. Partial
// or inconsistent evidence has unknown metrics, not fabricated zero values.
export async function readPaperDashboard(directory) {
  try {
    await privateDir(directory);
    const worker=join(directory,'worker.jsonl'),account=join(directory,'account');
    const raw=await read(worker), lines=raw.split('\n');
    const torn=lines.pop()!=='';check(lines.length<=67);
    const records=lines.map(JSON.parse);
    check(records.every((r,i)=>r?.seq===i+1));
    if(torn||records.at(-1)?.kind!=='END') return unavailable('INCOMPLETE_OR_ACTIVE');
    const start=records[0],end=records.at(-1),c=start.config;
    publicRequest('QUOTE',{inputMint:SOL,outputMint:c.tokenMint,amount:c.entryAmount});
    check(typeof c.initialCash==='string'&&/^[1-9][0-9]{0,29}$/.test(c.initialCash)&&BigInt(c.initialCash)>=BigInt(c.entryAmount));
    check(Number.isSafeInteger(c.intervalMs)&&c.intervalMs>=60000&&c.intervalMs<=86400000&&
      Number.isInteger(c.maxTicks)&&c.maxTicks>=1&&c.maxTicks<=32&&Number.isSafeInteger(c.durationMs)&&c.durationMs>=RESERVE&&c.durationMs<=86400000);
    check(time(start.startedAt)&&time(start.deadline)&&start.deadline===start.startedAt+c.durationMs&&modes.includes(start.sourceMode));
    check(same(start,{seq:1,kind:'START',method:'solana-paper-worker-v9',config:{tokenMint:c.tokenMint,entryAmount:c.entryAmount,
      initialCash:c.initialCash,intervalMs:c.intervalMs,maxTicks:c.maxTicks,durationMs:c.durationMs},startedAt:start.startedAt,deadline:start.deadline,
      sourceMode:start.sourceMode,qualification:'NONE',accountPath:'account',startReserveMs:RESERVE,cadence:'AFTER_COMPLETION_NO_CATCH_UP',stopOnNoEntry:true}));
    check(same((await readdir(directory)).sort(),['account','worker.jsonl']));await privateDir(account);
    const files=(await readdir(account)).sort();check(files.length<=c.maxTicks&&files.every((f,i)=>f===name(i+1)));
    let cash=c.initialCash,inventory='0',closed=0,expectedMarks=0,acceptedMarks=0,fees=0n;
    let closedPnl=0n,openCostBasis=0n;
    let peak=BigInt(cash),dd=0n,firstStart=null,lastAt=start.startedAt,lastResult=null,attempted=0,cancelled=false,cashBlocked=false;
    const attempts=[],equitySamples=[];
    const sample=s=>{const v=BigInt(s.equity);if(v>peak)peak=v;const d=((peak-v)*10000n+peak-1n)/peak;if(d>dd)dd=d;equitySamples.push(s);};
    for(let i=1;i<records.length-1;i+=2){
      const intent=records[i],result=records[i+1];
      check(same(intent,{seq:i+1,kind:'TICK_INTENT',attempt:attempted+1,at:intent.at})&&time(intent.at)&&
        intent.at>=lastAt+(attempted?c.intervalMs:0)&&start.deadline-intent.at>=RESERVE&&attempted<c.maxTicks&&
        (!lastResult||lastResult.result.position.status==='CLOSED'));
      check(time(result?.at)&&result.at>=intent.at);
      if(result.kind==='TICK_CANCELLED'){
        check(i+2===records.length-1&&same(result,{seq:i+2,kind:'TICK_CANCELLED',attempt:attempted+1,at:result.at}));
        cancelled=true;lastAt=result.at;break;
      }
      attempted++;check(result.kind==='TICK_RESULT');
      // A pre-entry balance refusal creates no attempt file. Reconcile only the
      // exact deterministic refusal proved by all preceding closed journals.
      if(result.result?.status==='BLOCKED'){
        check(i+2===records.length-1&&attempted===files.length+1&&lastResult?.status==='ATTEMPT_RECORDED'&&
          inventory==='0'&&BigInt(cash)<BigInt(c.entryAmount));
        lastResult={status:'BLOCKED',reason:'INSUFFICIENT_CASH',attempts:files.length,qualification:'NONE'};
        check(same(result,{seq:i+2,kind:'TICK_RESULT',attempt:attempted,at:result.at,result:lastResult}));
        cashBlocked=true;lastAt=result.at;break;
      }
      check(attempted<=files.length);
      const evidence=await read(join(account,name(attempted))),replay=replayPaperJournal(evidence);
      check(replay.status==='VERIFIED_MODEL_RESULT');
      const r=replay.result,p=r.position,config=JSON.parse(evidence.split('\n',1)[0]).config;
      check(r.sourceMode===start.sourceMode&&p.initialCash===cash&&p.tokenMint===c.tokenMint&&config.entryAmount===c.entryAmount&&
        r.startedAt>=intent.at&&r.endedAt<=result.at);
      // Closed results remain known even if a later position cannot be sold.
      // Its cost basis is the actual simulated cash debit, including entry fees,
      // not a liquidation value or an additional charge to closed-trade P&L.
      if(p.status==='CLOSED') closedPnl+=BigInt(p.netRealizedPnl);
      if(p.status==='OPEN_UNVALUED') openCostBasis=BigInt(p.initialCash)-BigInt(p.cash);
      firstStart??=r.startedAt;cash=p.cash;inventory=p.inventory;closed+=p.closedTrades;fees+=BigInt(p.networkFeesBase);
      if(r.mark!==null){expectedMarks++;if(r.mark.status==='VALUED_NOT_FILLED')acceptedMarks++;}
      for(const s of p.equitySamples) sample(s);
      const resolved=inventory==='0'&&['CLOSED','NO_ENTRY'].includes(p.status);
      lastResult={status:resolved?'ATTEMPT_RECORDED':'POSITION_QUARANTINED',attempts:attempted,closedTrades:closed,cash,inventory,
        netRealizedPnl:resolved?(BigInt(cash)-BigInt(c.initialCash)).toString():null,elapsedMs:r.endedAt-firstStart,maxDrawdown:null,
        sampledMaxDrawdownBps:acceptedMarks?Number(dd):null,expectedMarks,acceptedMarks,
        markCoverage:expectedMarks===0?'NO_OPENED_TRADES':expectedMarks===acceptedMarks?'SAMPLED_ONLY':'INCOMPLETE',
        unit:'SOL_LAMPORTS',benchmark:'UNCHANGED_SOL_RESERVE_NOT_FIAT_CASH',cashBenchmarkPnl:'0',qualification:'NONE',result:r};
      check(same(result,{seq:i+2,kind:'TICK_RESULT',attempt:attempted,at:result.at,result:lastResult}));
      attempts.push({attempt:attempted,startedAt:r.startedAt,endedAt:r.endedAt,reason:r.reason,position:p.status,
        cash:p.cash,inventory:p.inventory,netRealizedPnl:p.netRealizedPnl,networkFeesLamports:p.networkFeesBase,markStatus:r.mark?.status??null});
      lastAt=result.at;
    }
    check(attempted===files.length+(cashBlocked?1:0));
    const {reason,endedAt}=end.result;
    check(time(endedAt)&&endedAt>=lastAt);
    const permitted=cancelled?['STOP_REQUESTED','HORIZON_ADMISSION_STOP']:
      cashBlocked||lastResult?.status==='POSITION_QUARANTINED'?['ACCOUNT_STOP']:
      lastResult?.result.position.status==='NO_ENTRY'?['NO_CLOSED_TRADE']:
      attempted===c.maxTicks?['STOP_REQUESTED','TICK_LIMIT']:['STOP_REQUESTED','HORIZON_ADMISSION_STOP'];
    check(permitted.includes(reason)&&same(end,{seq:records.length,kind:'END',result:{status:'STOPPED',reason,attempted,
      startedAt:start.startedAt,endedAt,sourceMode:start.sourceMode,qualification:'NONE',lastResult}}));
    check(openCostBasis>=0n&&BigInt(c.initialCash)+closedPnl-openCostBasis===BigInt(cash));
    check(raw===await read(worker)&&same(files,(await readdir(account)).sort()));
    return {status:'RECONCILED_TERMINAL_MODEL',liveness:'UNKNOWN',qualification:'NONE',sourceMode:start.sourceMode,
      stopReason:reason,...(cashBlocked?{accountStopReason:'INSUFFICIENT_CASH'}:{}),tokenMint:c.tokenMint,startedAt:start.startedAt,endedAt,metrics:{unit:'SOL_LAMPORTS',initialCash:c.initialCash,cash,inventory,
        closedTrades:closed,netRealizedPnl:inventory==='0'?(BigInt(cash)-BigInt(c.initialCash)).toString():null,
        closedTradeNetRealizedPnl:closedPnl.toString(),openPositionCostBasisLamports:openCostBasis.toString(),
        networkFeesLamports:fees.toString(),elapsedMs:endedAt-start.startedAt,maxDrawdown:null,sampledMaxDrawdownBps:acceptedMarks?Number(dd):null,
        expectedMarks,acceptedMarks,markCoverage:expectedMarks===0?'NO_OPENED_TRADES':expectedMarks===acceptedMarks?'SAMPLED_ONLY':'INCOMPLETE',
        benchmark:'UNCHANGED_SOL_RESERVE_NOT_FIAT_CASH',benchmarkPnl:'0'},attempts,equitySamples};
  } catch {return unavailable('UNVERIFIED_EVIDENCE');}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(process.argv.length!==3){console.error('Usage: node scripts/solana-paper-dashboard.mjs PRIVATE_WORKER_DIR');process.exitCode=2;}
  else {const view=await readPaperDashboard(process.argv[2]);console.log(JSON.stringify(view));if(view.status!=='RECONCILED_TERMINAL_MODEL')process.exitCode=1;}
}
