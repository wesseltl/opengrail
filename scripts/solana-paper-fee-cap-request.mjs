// Versioned diagnostic request contract only. Never used for trading admission.
import {publicRequest,inspectObservation} from './solana-public-quote-evidence.mjs';

const VERSION='solana-fee-cap-diagnostic-v1';
const CASES=Object.freeze({
  A:Object.freeze({}),
  B:Object.freeze({priorityFeeLamports:'140000',jitoTipLamports:'10000',broadcastFeeType:'maxCap'}),
  C:Object.freeze({priorityFeeLamports:'140000',jitoTipLamports:'10000',broadcastFeeType:'exactFee'})
});

export function feeCapRequest(caseId,input) {
  if(typeof caseId!=='string'||!Object.hasOwn(CASES,caseId)) throw Error('FEE_CAP_CASE');
  if(!input||typeof input!=='object'||Array.isArray(input)||
    Object.keys(input).sort().join(',')!=='amount,inputMint,outputMint') throw Error('FEE_CAP_INPUT');
  const base=publicRequest('QUOTE',input);
  const url=new URL(base.url);
  for(const [key,value] of Object.entries(CASES[caseId])) url.searchParams.set(key,value);
  return {version:VERSION,caseId,base,url:url.href};
}

export function assertFeeCapRequest(request) {
  const base=request?.base;
  const expected=feeCapRequest(request?.caseId,{inputMint:base?.inputMint,outputMint:base?.outputMint,amount:base?.amount});
  if(JSON.stringify(expected)!==JSON.stringify(request)) throw Error('FEE_CAP_REQUEST_BINDING');
  return expected;
}

// A future reviewed transport must retain the exact request in its receipt.
// This validates that binding, not that a remote server really received it.
// Use the original inspector only for base quote schema validation; its result
// is not evidence that the unmodified URL was contacted.
export function inspectFeeCapReceipt(request,boundReceipt,policy) {
  const expected=assertFeeCapRequest(request);
  if(JSON.stringify(expected)!==JSON.stringify(boundReceipt?.request)) throw Error('FEE_CAP_RECEIPT_BINDING');
  const receipt=boundReceipt.receipt;
  const finish=(status,reason,extra={})=>({request:expected,receipt,status,reason,...extra,
    qualification:'NONE',completeExecutionCost:false,fillAllowed:false,netRealizedPnl:null});
  if(!receipt||typeof receipt!=='object') throw Error('FEE_CAP_RECEIPT');
  if([401,403,429].includes(receipt.httpStatus)) return finish('STOP','PROVIDER_ACCESS_OR_RATE_LIMIT');
  if(receipt.failure) return finish('REJECTED',receipt.failure);
  const inspected=inspectObservation(expected.base,receipt,policy);
  if(inspected.status!=='QUOTE_EVIDENCE_ONLY'&&inspected.reason!=='SIGNATURE_FEE_BELOW_MINIMUM')
    return finish('REJECTED',inspected.reason);
  const body=JSON.parse(receipt.body);
  if(body.router!=='metis'||body.gasless!==false) return finish('REJECTED','UNSUPPORTED_ROUTE');
  const amount=body.prioritizationFeeLamports;
  if(!Number.isSafeInteger(amount)||amount<0) return finish('REJECTED','COMBINED_COST_UNAVAILABLE');
  const metadata={requestId:body.requestId,router:body.router,mode:body.mode??null,
    baseInspectionStatus:inspected.status,baseInspectionReason:inspected.reason??null,
    reportedCombinedLamports:String(amount),requestedBroadcastFees:CASES[expected.caseId]};
  if(expected.caseId==='C'&&amount<150000) return finish('REJECTED','EXACT_COMBINED_BELOW_REQUESTED',metadata);
  return finish('OBSERVED_QUOTE_ONLY',null,metadata);
}
