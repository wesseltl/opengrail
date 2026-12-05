// Local paper-only candidate. No transaction, wallet, signing or execution endpoint.
import {open} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {publicRequest,inspectObservation} from './solana-public-quote-evidence.mjs';
import {fetchReceipt} from './solana-paper-evidence-runner.mjs';
import {evaluateSolanaRoundTrip} from './solana-paper-roundtrip.mjs';

const SOL='So11111111111111111111111111111111111111112';
export const RULES=Object.freeze({
  maxAgeMs:10000,minPoolUsd:10000,maxImpactBps:100,slippageBps:50,
  maxPoolShareBps:25,holdMs:30000,windowMs:120000,
  costModel:'NET_QUOTE_OUTPUT_ASSUMPTION_PLUS_ALL_REPORTED_LAMPORT_FEES',
  benchmark:'UNCHANGED_SOL_RESERVE_NOT_FIAT_CASH'
});
export const MARK_RULES=Object.freeze({...RULES,markOffsetMs:15000,markLatenessMs:5000});
export const SAMPLE_METHOD='solana-paper-sampled-v27';
// A known authorization refusal is distinct from an unavailable mark. The
// HTTP status survives even if the bounded response body could not be read.
export const accessDenied=receipt=>receipt.httpStatus===401||receipt.httpStatus===403;
export const markDenied=mark=>mark?.reason==='MARK_POOL_ACCESS_DENIED'||mark?.reason==='MARK_QUOTE_ACCESS_DENIED';
export function markWindow(buyAt,at) {
  return at>=buyAt+MARK_RULES.markOffsetMs&&at<=buyAt+MARK_RULES.markOffsetMs+MARK_RULES.markLatenessMs;
}
export function markConfig(config,buyAt) {
  return {...config,endAt:Math.min(config.endAt,buyAt+RULES.holdMs)};
}
export function markOutcome(bridge,state) {
  return state.acceptedMarks===1?{status:'VALUED_NOT_FILLED',reason:null}:
    {status:'MISSING_MARK',reason:bridge.reason??state.audit.at(-1)?.code??'MARK_REJECTED'};
}
const rejected=reason=>({status:'REJECTED',reason});
const atomic=s=>typeof s==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(s);

// The screen is a conservative size filter, not evidence of actual route capacity.
// Receipt timestamps are local observations, never fabricated provider timestamps.
export function bridgeQuote({pool,quote,side,decisionAt,config}) {
  if(pool.inspection.status!=='SCREENED_POOL_ONLY'||quote.inspection.status!=='QUOTE_EVIDENCE_ONLY')
    return rejected('EVIDENCE_REJECTED');
  const p=pool.receipt,q=quote.receipt,i=quote.inspection;
  if(!Number.isSafeInteger(decisionAt)||decisionAt<q.receivedAt||
     q.requestedAt<p.receivedAt||decisionAt-p.receivedAt>RULES.maxAgeMs||
     decisionAt-q.requestedAt>RULES.maxAgeMs||decisionAt>config.endAt)
    return rejected('STALE_AT_DECISION');
  const b=JSON.parse(q.body);
  if(b.expireAt!=null&&Date.parse(b.expireAt)<=decisionAt) return rejected('EXPIRED_AT_DECISION');
  if(b.router!=='metis'||b.gasless!==false) return rejected('UNMODELLED_ROUTER_OR_GASLESS');
  // Limit v5 to a single direct route linked to the screened pool.
  const leg=b.routePlan.length===1?b.routePlan[0]:null,s=leg?.swapInfo;
  const matched=pool.inspection.pools.find(x=>x.pairAddress===s?.ammKey);
  if(!matched||s.inputMint!==quote.request.inputMint||s.outputMint!==quote.request.outputMint||
     s.inAmount!==i.inAmount||!atomic(s.outAmount)||BigInt(s.outAmount)<BigInt(i.outAmount)||
     !(leg.bps===10000||leg.percent===100)) return rejected('UNMATCHED_DIRECT_ROUTE');
  if(typeof b.inUsdValue!=='number'||!Number.isFinite(b.inUsdValue)||b.inUsdValue<=0||
     b.inUsdValue>matched.liquidityUsd*RULES.maxPoolShareBps/10000)
    return rejected('POOL_SIZE_OR_USD_UNKNOWN');
  const fees=Object.values(i.networkFees);
  if(fees.length!==3||!fees.every(atomic)||i.feeBps>=10000)
    return rejected('UNKNOWN_OR_INVALID_COST');
  if(i.platformFee!=null&&(!atomic(i.platformFee.amount)||i.platformFee.feeMint!==i.feeMint||
     !Number.isInteger(i.platformFee.feeBps)||i.platformFee.feeBps<0||
     i.platformFee.feeBps>i.feeBps)) return rejected('PLATFORM_FEE_SCHEMA');
  const network=fees.reduce((sum,x)=>sum+BigInt(x),0n);
  const inputFee=i.feeMint===quote.request.inputMint;
  // Rate-derived estimate, not a separately charged fee or a verified total amount.
  const feeBase=BigInt(inputFee?i.inAmount:i.outAmount), rate=BigInt(i.feeBps);
  const denominator=inputFee?10000n:10000n-rate;
  const estimate=(feeBase*rate+denominator-1n)/denominator;
  const impact=Math.ceil(Math.abs(b.priceImpact)*100);
  if(impact>RULES.maxImpactBps) return rejected('IMPACT');
  return {status:'MODELLED_EVENT',event:{
    side,intentAt:q.requestedAt,observedAt:q.receivedAt,receivedAt:decisionAt,
    inputMint:quote.request.inputMint,outputMint:quote.request.outputMint,
    inAmount:i.inAmount,outAmount:i.outAmount,minOutAmount:i.minOutAmount,
    liquidityCapIn:i.inAmount,networkFeeBase:network.toString(),
    tradeFeeIn:inputFee?estimate.toString():'0',impactBps:impact,routeAvailable:true
  },costEvidence:{
    model:RULES.costModel,feeMint:i.feeMint,feeBps:i.feeBps,
    rateDerivedFeeEstimateAtomic:estimate.toString(),providerPlatformFee:i.platformFee,
    networkFees:i.networkFees,networkCostTreatment:'MODEL_ALL_AS_PAID_BY_SIMULATED_ACCOUNT_IN_SOL',
    outputTreatment:'ASSUME_ALREADY_NET_DO_NOT_DEDUCT_AGAIN',providerObservedAt:null,
    localReceiptAt:q.receivedAt,decisionAt,matchedPool:matched,quotedInputUsd:b.inUsdValue,
    depthTreatment:'SCREEN_AND_EXACT_QUOTE_ONLY_NOT_VERIFIED_EXECUTION'
  }};
}

// This is the sampled entry point for explicitly injected fixture/transport tests. Public smoke is read-only.
// A fresh private path is required; incomplete journals are never silently resumed.
export async function runPaperAttempt({path,tokenMint,entryAmount,initialCash,fetcher=fetch,
  clock=Date.now,wait=delay,timeoutMs=10000}) {
  // Quote-only costs remain incomplete; fixtures and offline replay stay separate.
  if(fetcher===fetch) throw Error('PUBLIC_COST_EVIDENCE_INCOMPLETE');
  const startedAt=clock();
  const poolRequest=publicRequest('POOL',{mint:tokenMint});
  const buyRequest=publicRequest('QUOTE',{inputMint:SOL,outputMint:tokenMint,amount:entryAmount});
  const config={baseMint:SOL,tokenMint,initialCash,entryAmount,startAt:startedAt,
    endAt:startedAt+RULES.windowMs,maxAgeMs:RULES.maxAgeMs,maxImpactBps:RULES.maxImpactBps,
    slippageBps:RULES.slippageBps};
  const events=[];
  let state=evaluateSolanaRoundTrip(config,events);
  let mark=null,markQuoteId=null;
  const journal=await open(path,'wx',0o600);
  let seq=0;
  const append=async record=>{
    await journal.writeFile(JSON.stringify({seq:++seq,...record})+'\n');
    await journal.sync();
  };
  const observe=async request=>{
    await append({kind:'REQUEST',request});
    const receipt=await fetchReceipt(request,{fetcher,clock,timeoutMs});
    const inspection=receipt.failure?rejected(receipt.failure):inspectObservation(request,receipt,RULES);
    const observation={request,receipt,inspection};
    await append({kind:'OBSERVATION',...observation});
    return observation;
  };
  const finish=async reason=>{
    const endedAt=clock();
    const result={reason,sourceMode:fetcher===fetch&&clock===Date.now&&wait===delay?'PUBLIC_QUOTE_MODEL':'INJECTED_FIXTURE_OR_TRANSPORT',
      qualification:'NONE',benchmark:RULES.benchmark,unit:'SOL_LAMPORTS',
      startedAt,endedAt,elapsedMs:endedAt-startedAt,mark,position:state};
    await append({kind:'END',result});
    return result;
  };
  const apply=async (pool,quote,side,decisionConfig=config)=>{
    const decisionAt=clock();
    const bridge=bridgeQuote({pool,quote,side,decisionAt,config:decisionConfig});
    if(bridge.status==='MODELLED_EVENT') {
      events.push(bridge.event);
      state=evaluateSolanaRoundTrip(config,events);
    }
    await append({kind:'DECISION',side,decisionAt,bridge,state});
    return bridge;
  };
  try {
    await append({kind:'START',method:SAMPLE_METHOD,rules:MARK_RULES,config,
      qualification:'NONE',sourceMode:fetcher===fetch&&clock===Date.now&&wait===delay?'PUBLIC_QUOTE_MODEL':'INJECTED_FIXTURE_OR_TRANSPORT'});
    const pool=await observe(poolRequest);
    if(pool.inspection.status!=='SCREENED_POOL_ONLY') return await finish('ENTRY_POOL_REJECTED');
    const buy=await observe(buyRequest);
    const entry=await apply(pool,buy,'BUY');
    if(state.status!=='OPEN_UNVALUED') return await finish(entry.reason??state.audit.at(-1)?.code??'BUY_REJECTED');
    // The full net position has been file-synchronized before requesting the exit.
    const buyAt=entry.event.receivedAt;
    const waitUntil=async target=>{const remaining=target-clock();if(remaining>0) await wait(remaining);};
    await waitUntil(buyAt+MARK_RULES.markOffsetMs);
    const markAt=clock();
    await append({kind:'MARK_INTENT',at:markAt});
    if(!markWindow(buyAt,markAt)) mark={status:'MISSING_MARK',reason:'MARK_OUTSIDE_FROZEN_WINDOW'};
    else {
      const markPool=await observe(poolRequest);
      if(accessDenied(markPool.receipt)) mark={status:'MISSING_MARK',reason:'MARK_POOL_ACCESS_DENIED'};
      else if(markPool.inspection.status!=='SCREENED_POOL_ONLY') mark={status:'MISSING_MARK',reason:'MARK_POOL_REJECTED'};
      else {
        const quote=await observe(publicRequest('QUOTE',{inputMint:tokenMint,outputMint:SOL,amount:state.inventory}));
        markQuoteId=quote.inspection.requestId??null;
        if(accessDenied(quote.receipt)) mark={status:'MISSING_MARK',reason:'MARK_QUOTE_ACCESS_DENIED'};
        else if(markQuoteId===buy.inspection.requestId) mark={status:'MISSING_MARK',reason:'REUSED_QUOTE_ID'};
        else mark=markOutcome(await apply(markPool,quote,'MARK',markConfig(config,buyAt)),state);
      }
    }
    await append({kind:'MARK_OUTCOME',mark});
    // Do not request another mark or exit after an explicit access refusal.
    // Leave the bought inventory unvalued; the account will quarantine it.
    if(markDenied(mark)) return await finish('MARK_PROVIDER_ACCESS_DENIED');
    await waitUntil(buyAt+RULES.holdMs);
    const exitIntent=clock();
    await append({kind:'EXIT_INTENT',at:exitIntent});
    if(exitIntent<buyAt+RULES.holdMs||exitIntent>config.endAt) return await finish('EXIT_OUTSIDE_FROZEN_WINDOW');
    const exitPool=await observe(poolRequest);
    if(exitPool.inspection.status!=='SCREENED_POOL_ONLY') return await finish('EXIT_POOL_REJECTED');
    const sell=await observe(publicRequest('QUOTE',{inputMint:tokenMint,outputMint:SOL,amount:state.inventory}));
    if(sell.inspection.requestId===buy.inspection.requestId||(markQuoteId!==null&&sell.inspection.requestId===markQuoteId)) return await finish('REUSED_QUOTE_ID');
    const exit=await apply(exitPool,sell,'SELL');
    return await finish(state.status==='CLOSED'?'CLOSED_SIMULATION':exit.reason??state.audit.at(-1)?.code??'EXIT_REJECTED');
  } finally {await journal.close();}
}
