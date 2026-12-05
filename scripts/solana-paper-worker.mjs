// Finite, operator-started local paper worker. No automatic resume or live execution.
import {lstat,readdir,mkdir,open} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {publicRequest} from './solana-public-quote-evidence.mjs';

const MAX_TICKS=32, MIN_INTERVAL=60000, MAX_DURATION=86400000, START_RESERVE=180000;
const SOL='So11111111111111111111111111111111111111112';
const amount=s=>typeof s==='string'&&/^[1-9][0-9]{0,29}$/.test(s);
function validate(config) {
  const {tokenMint,entryAmount,initialCash,intervalMs,maxTicks,durationMs}=config;
  if(typeof tokenMint!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(tokenMint)||tokenMint===SOL||
    !amount(entryAmount)||!amount(initialCash)||BigInt(entryAmount)>BigInt(initialCash)||
    !Number.isSafeInteger(intervalMs)||intervalMs<MIN_INTERVAL||intervalMs>MAX_DURATION||
    !Number.isInteger(maxTicks)||maxTicks<1||maxTicks>MAX_TICKS||
    !Number.isSafeInteger(durationMs)||durationMs<START_RESERVE||durationMs>MAX_DURATION) throw Error('WORKER_CONFIG');
  let n=0n,bytes=0;
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  for(const c of tokenMint) n=n*58n+BigInt(alphabet.indexOf(c));
  for(;n;n>>=8n) bytes++;
  if(bytes+tokenMint.match(/^1*/)[0].length!==32) throw Error('WORKER_MINT');
  // Validate the actual provider request before consuming the exclusive worker root.
  // This shares the adapter's exact-input atomic bounds without performing I/O.
  try {publicRequest('QUOTE',{inputMint:SOL,outputMint:tokenMint,amount:entryAmount});}
  catch {throw Error('WORKER_CONFIG');}
  return Object.freeze({tokenMint,entryAmount,initialCash,intervalMs,maxTicks,durationMs});
}
async function accountTick(options) {
  const {runPaperAccountTick}=await import('./solana-paper-sampled-account.mjs');
  return runPaperAccountTick(options);
}
async function syncDirectory(path) {
  const handle=await open(path,'r');
  try {await handle.sync();} finally {await handle.close();}
}

// A fresh dedicated private root is mandatory. The journal's exclusive creation
// is the admission fence; neither a finished nor interrupted run can be restarted in place.
export async function runPaperWorker({directory,config,signal,fetcher=fetch,clock=Date.now,
  wait=delay,accountWait=delay}) {
  const rules=validate(config);
  // Quote-only cost coverage is incomplete (v31/v34). Do not start a public
  // paper trial until route-specific fee/tip/payer/amount semantics are resolved.
  // Changing the clock or scheduler must not bypass the default-transport gate.
  // Read-only provider/RPC diagnostics and explicitly injected fixtures remain separate.
  if(fetcher===fetch) throw Error('PUBLIC_COST_EVIDENCE_INCOMPLETE');
  const mode=fetcher===fetch&&clock===Date.now&&wait===delay&&accountWait===delay
    ?'PUBLIC_QUOTE_MODEL':'INJECTED_FIXTURE_OR_TRANSPORT';
  const root=await lstat(directory);
  if(!root.isDirectory()||(root.mode&0o077)!==0) throw Error('PRIVATE_DIRECTORY_REQUIRED');
  if((await readdir(directory)).length) throw Error('WORKER_DIRECTORY_NOT_EMPTY');
  let lastAt=-1;
  const now=()=>{
    const at=clock();
    if(!Number.isSafeInteger(at)||at<0||at<lastAt) throw Error('WORKER_CLOCK_REGRESSION');
    lastAt=at;return at;
  };
  const startedAt=now(),deadline=startedAt+rules.durationMs;
  if(!Number.isSafeInteger(deadline)) throw Error('WORKER_CLOCK_RANGE');
  const journal=await open(join(directory,'worker.jsonl'),'wx',0o600);
  let seq=0,attempted=0,lastResult=null;
  const append=async record=>{
    await journal.writeFile(JSON.stringify({seq:++seq,...record})+'\n');
    await journal.sync();
  };
  const finish=async reason=>{
    const result={status:'STOPPED',reason,attempted,startedAt,endedAt:now(),sourceMode:mode,
      qualification:'NONE',lastResult};
    await append({kind:'END',result});return result;
  };
  try {
    await append({kind:'START',method:'solana-paper-worker-v9',config:rules,startedAt,deadline,
      sourceMode:mode,qualification:'NONE',accountPath:'account',startReserveMs:START_RESERVE,
      cadence:'AFTER_COMPLETION_NO_CATCH_UP',stopOnNoEntry:true});
    await syncDirectory(directory);
    const account=join(directory,'account');
    await mkdir(account,{mode:0o700});
    await syncDirectory(directory);
    while(attempted<rules.maxTicks) {
      if(signal?.aborted) return await finish('STOP_REQUESTED');
      const at=now();
      if(deadline-at<START_RESERVE) return await finish('HORIZON_ADMISSION_STOP');
      await append({kind:'TICK_INTENT',attempt:attempted+1,at});
      // A stop or delay after durable intent must not launch a new attempt.
      if(signal?.aborted||deadline-now()<START_RESERVE) {
        await append({kind:'TICK_CANCELLED',attempt:attempted+1,at:now()});
        return await finish(signal?.aborted?'STOP_REQUESTED':'HORIZON_ADMISSION_STOP');
      }
      attempted++;
      // Deliberately do not interrupt an admitted account tick; it owns the position/journal.
      const result=await accountTick({directory:account,tokenMint:rules.tokenMint,entryAmount:rules.entryAmount,
        initialCash:rules.initialCash,fetcher,clock,wait:accountWait});
      const completedAt=now();
      lastResult=result;
      await syncDirectory(account);
      await append({kind:'TICK_RESULT',attempt:attempted,at:completedAt,result});
      if(result.status!=='ATTEMPT_RECORDED') return await finish('ACCOUNT_STOP');
      if(result.result?.position?.status!=='CLOSED'||result.inventory!=='0') return await finish('NO_CLOSED_TRADE');
      if(signal?.aborted) return await finish('STOP_REQUESTED');
      if(attempted===rules.maxTicks) return await finish('TICK_LIMIT');
      const nextAt=completedAt+rules.intervalMs;
      if(deadline-nextAt<START_RESERVE) return await finish('HORIZON_ADMISSION_STOP');
      const remaining=nextAt-now();
      if(remaining>0) {
        try {await wait(remaining,undefined,{signal});}
        catch(error) {if(signal?.aborted) return await finish('STOP_REQUESTED');throw error;}
      }
      if(now()<nextAt&&!signal?.aborted) throw Error('WORKER_EARLY_WAKE');
    }
    return await finish('TICK_LIMIT');
  } finally {await journal.close();}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const args=process.argv.slice(2);
  if(args.length!==7) {
    console.error('Usage: node scripts/solana-paper-worker.mjs PRIVATE_EMPTY_DIR MINT ENTRY_LAMPORTS INITIAL_LAMPORTS INTERVAL_MS MAX_TICKS DURATION_MS');
    process.exitCode=2;
  } else {
    const [directory,tokenMint,entryAmount,initialCash,interval,max,duration]=args;
    const signal=new AbortController();
    const stop=()=>signal.abort();
    process.on('SIGINT',stop);process.on('SIGTERM',stop);
    try {
      const result=await runPaperWorker({directory,config:{tokenMint,entryAmount,initialCash,
        intervalMs:Number(interval),maxTicks:Number(max),durationMs:Number(duration)},signal:signal.signal});
      console.log(JSON.stringify({status:result.status,reason:result.reason,attempted:result.attempted,qualification:'NONE'}));
    } catch(error) {console.error('WORKER_STOPPED_UNVERIFIED',error.message);process.exitCode=1;}
    finally {process.off('SIGINT',stop);process.off('SIGTERM',stop);}
  }
}
