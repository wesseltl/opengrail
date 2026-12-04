// Offline v8/v27 journal verification, never resume, write or fetch.
import {isDeepStrictEqual} from 'node:util';
import {RULES,MARK_RULES,bridgeQuote,markWindow,markConfig,markOutcome,SAMPLE_METHOD,accessDenied,markDenied} from './solana-paper-sampled-runner.mjs';
import {publicRequest,inspectObservation} from './solana-public-quote-evidence.mjs';
import {evaluateSolanaRoundTrip} from './solana-paper-roundtrip.mjs';

const MAX_BYTES=8*1024*1024;
const SOL='So11111111111111111111111111111111111111112';
const missing=Symbol('missing record');
const modes=['PUBLIC_QUOTE_MODEL','INJECTED_FIXTURE_OR_TRANSPORT'];
const failures=['BODY_BOUND','TIMEOUT','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','TRANSPORT','HTTP_CACHE_AGE'];
const check=(condition,code)=>{if(!condition) throw Error(code);};
const same=(a,b,code)=>check(isDeepStrictEqual(a,b),code);

export function replayPaperJournal(text) {
  let position=null, verifiedRecords=0, tornTail=false;
  try {
    check(typeof text==='string'&&Buffer.byteLength(text)<=MAX_BYTES,'JOURNAL_BOUND');
    const lines=text.split('\n');
    tornTail=lines.pop()!=='';
    check(lines.length<=21,'RECORD_BOUND');
    let index=0, lastAt=0;
    const take=kind=>{
      if(index===lines.length) throw missing;
      const record=JSON.parse(lines[index]);
      check(record?.seq===index+1&&record.kind===kind,'RECORD_ORDER');
      index++;
      return record;
    };
    const verify=(r,body)=>{
      same(r,{seq:verifiedRecords+1,...body},'RECORD_CONTENT');
      verifiedRecords++;
    };
    const timestamp=at=>{
      check(Number.isSafeInteger(at)&&at>=lastAt,'TIMESTAMP_ORDER');
      lastAt=at;
    };
    const start=take('START');
    const {config,sourceMode,method}=start;
    check(method==='solana-paper-sampled-v8'||method===SAMPLE_METHOD,'METHOD');
    const stopOnAccessDenied=method===SAMPLE_METHOD;
    check(modes.includes(sourceMode),'SOURCE_MODE');
    const {tokenMint,initialCash,entryAmount,startAt}=config;
    timestamp(startAt);
    const expectedConfig={baseMint:SOL,tokenMint,initialCash,entryAmount,startAt,
      endAt:startAt+RULES.windowMs,maxAgeMs:RULES.maxAgeMs,maxImpactBps:RULES.maxImpactBps,slippageBps:RULES.slippageBps};
    same(config,expectedConfig,'CONFIG');
    const initial=evaluateSolanaRoundTrip(config,[]);
    const poolRequest=publicRequest('POOL',{mint:tokenMint});
    const buyRequest=publicRequest('QUOTE',{inputMint:SOL,outputMint:tokenMint,amount:entryAmount});
    verify(start,{kind:'START',method,rules:MARK_RULES,config,qualification:'NONE',sourceMode});
    position=initial;
    const events=[];
    let mark=null,markQuoteId=null;
    const observe=request=>{
      verify(take('REQUEST'),{kind:'REQUEST',request});
      const r=take('OBSERVATION'), {receipt}=r;
      const {requestedAt,receivedAt,httpStatus,body,failure}=receipt;
      timestamp(requestedAt);timestamp(receivedAt);
      check(httpStatus===null||(Number.isInteger(httpStatus)&&httpStatus>=100&&httpStatus<=599),'HTTP_STATUS');
      check(typeof body==='string'&&Buffer.byteLength(body)<=524288,'BODY_BOUND');
      check(failure===null||(failures.includes(failure)&&body===''),'FAILURE_SCHEMA');
      check(failure!==null||httpStatus!==null,'MISSING_HTTP_STATUS');
      const ageEvidence=failure==='HTTP_CACHE_AGE'?{cacheAgeSeconds:receipt.cacheAgeSeconds}:{};
      if(failure==='HTTP_CACHE_AGE') check(httpStatus===200&&(receipt.cacheAgeSeconds===null||
        (Number.isSafeInteger(receipt.cacheAgeSeconds)&&receipt.cacheAgeSeconds>0)),'CACHE_AGE_SCHEMA');
      same(receipt,{requestedAt,receivedAt,httpStatus,body,failure,...ageEvidence},'RECEIPT_SCHEMA');
      const inspection=failure?{status:'REJECTED',reason:failure}:inspectObservation(request,receipt,RULES);
      verify(r,{kind:'OBSERVATION',request,receipt,inspection});
      return {request,receipt,inspection};
    };
    const decide=(pool,quote,side,decisionConfig=config)=>{
      const r=take('DECISION'),{decisionAt}=r;
      timestamp(decisionAt);
      const bridge=bridgeQuote({pool,quote,side,decisionAt,config:decisionConfig});
      if(bridge.status==='MODELLED_EVENT') events.push(bridge.event);
      const next=evaluateSolanaRoundTrip(config,events);
      verify(r,{kind:'DECISION',side,decisionAt,bridge,state:next});
      position=next;
      return bridge;
    };
    const finish=reason=>{
      const r=take('END'),endedAt=r.result?.endedAt;
      timestamp(endedAt);
      const result={reason,sourceMode,qualification:'NONE',benchmark:RULES.benchmark,unit:'SOL_LAMPORTS',
        startedAt:startAt,endedAt,elapsedMs:endedAt-startAt,mark,position};
      verify(r,{kind:'END',result});
      check(index===lines.length&&!tornTail,'TRAILING_DATA');
      return {status:'VERIFIED_MODEL_RESULT',verifiedRecords,tornTail:false,result,qualification:'NONE',resumeAllowed:false};
    };
    const pool=observe(poolRequest);
    if(pool.inspection.status!=='SCREENED_POOL_ONLY') return finish('ENTRY_POOL_REJECTED');
    const buy=observe(buyRequest),entry=decide(pool,buy,'BUY');
    if(position.status!=='OPEN_UNVALUED') return finish(entry.reason??position.audit.at(-1)?.code??'BUY_REJECTED');
    const buyAt=entry.event.receivedAt;
    const markIntent=take('MARK_INTENT');
    timestamp(markIntent.at);verify(markIntent,{kind:'MARK_INTENT',at:markIntent.at});
    if(!markWindow(buyAt,markIntent.at)) mark={status:'MISSING_MARK',reason:'MARK_OUTSIDE_FROZEN_WINDOW'};
    else {
      const markPool=observe(poolRequest);
      if(stopOnAccessDenied&&accessDenied(markPool.receipt)) mark={status:'MISSING_MARK',reason:'MARK_POOL_ACCESS_DENIED'};
      else if(markPool.inspection.status!=='SCREENED_POOL_ONLY') mark={status:'MISSING_MARK',reason:'MARK_POOL_REJECTED'};
      else {
        const quote=observe(publicRequest('QUOTE',{inputMint:tokenMint,outputMint:SOL,amount:position.inventory}));
        markQuoteId=quote.inspection.requestId??null;
        if(stopOnAccessDenied&&accessDenied(quote.receipt)) mark={status:'MISSING_MARK',reason:'MARK_QUOTE_ACCESS_DENIED'};
        else if(markQuoteId===buy.inspection.requestId) mark={status:'MISSING_MARK',reason:'REUSED_QUOTE_ID'};
        else {
          const bridge=decide(markPool,quote,'MARK',markConfig(config,buyAt));
          mark=markOutcome(bridge,position);
        }
      }
    }
    verify(take('MARK_OUTCOME'),{kind:'MARK_OUTCOME',mark});
    if(stopOnAccessDenied&&markDenied(mark)) return finish('MARK_PROVIDER_ACCESS_DENIED');
    const intent=take('EXIT_INTENT');
    timestamp(intent.at);verify(intent,{kind:'EXIT_INTENT',at:intent.at});
    if(intent.at<entry.event.receivedAt+RULES.holdMs||intent.at>config.endAt) return finish('EXIT_OUTSIDE_FROZEN_WINDOW');
    const exitPool=observe(poolRequest);
    if(exitPool.inspection.status!=='SCREENED_POOL_ONLY') return finish('EXIT_POOL_REJECTED');
    const sell=observe(publicRequest('QUOTE',{inputMint:tokenMint,outputMint:SOL,amount:position.inventory}));
    if(sell.inspection.requestId===buy.inspection.requestId||(markQuoteId!==null&&sell.inspection.requestId===markQuoteId)) return finish('REUSED_QUOTE_ID');
    const exit=decide(exitPool,sell,'SELL');
    return finish(position.status==='CLOSED'?'CLOSED_SIMULATION':exit.reason??position.audit.at(-1)?.code??'EXIT_REJECTED');
  } catch(error) {
    if(error===missing) return {status:'INCOMPLETE',verifiedRecords,tornTail,lastVerifiedPosition:position,
      result:null,qualification:'NONE',resumeAllowed:false};
    return {status:'INVALID',verifiedRecords,tornTail,reason:error instanceof SyntaxError?'JSON':error.message,
      result:null,qualification:'NONE',resumeAllowed:false};
  }
}
