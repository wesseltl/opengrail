// Offline diagnostic only. Never fetches, signs, constructs transactions or admits fills.
// A supplied receipt is not authenticated provider evidence.
const endpoint='https://api.mainnet-beta.solana.com';
const plan=()=>[
  {id:1,method:'getSlot',params:[{commitment:'processed'}]},
  {id:2,method:'getRecentPrioritizationFees',params:[]},
  {id:3,method:'getMinimumBalanceForRentExemption',params:[165,{commitment:'finalized'}]},
  {id:4,method:'getSlot',params:[{commitment:'processed'}]}
].map(x=>({endpoint,jsonrpc:'2.0',...x}));
export const rpcCostRequests=plan;
const uint=x=>Number.isSafeInteger(x)&&x>=0;
const max=(a,b)=>a>b?a:b;
const policy=Object.freeze({maxAgeMs:10000,maxSlotSpan:32,maxSampleLag:32,maxHistorySlots:300,
  computeUnitLimit:1400000,microLamportsFloor:100000,signatureCount:2,lamportsPerSignature:5000,
  standardAccountCount:2,accountDataBytes:165,priorDepositFloorLamports:1488440});
// Return the exact supplied receipts for review, not a purported execution proof.
export function inspectRpcCostEvidence(receipts,evaluatedAt) {
  const reject=reason=>({status:'REJECTED',reason,fillAllowed:false,completeExecutionCost:false});
  if(!uint(evaluatedAt)||!Array.isArray(receipts)||receipts.length!==4) return reject('INPUT');
  const requests=plan(),values=[];
  let previous=0;
  for(const [i,r] of receipts.entries()) {
    if(!r||JSON.stringify(r.request)!==JSON.stringify(requests[i])) return reject('REQUEST_BINDING');
    if(!uint(r.requestedAt)||!uint(r.receivedAt)||r.requestedAt<previous||r.receivedAt<=r.requestedAt||
       r.receivedAt>evaluatedAt||evaluatedAt-r.requestedAt>policy.maxAgeMs) return reject('RECEIPT_TIME');
    previous=r.receivedAt;
    if(r.failure!==null||r.httpStatus!==200||!(r.cacheAgeSeconds===null||r.cacheAgeSeconds===0)) return reject('TRANSPORT');
    if(typeof r.body!=='string'||r.body.length>65536) return reject('BODY');
    let b;
    try {b=JSON.parse(r.body);} catch {return reject('JSON');}
    if(!b||b.jsonrpc!=='2.0'||b.id!==requests[i].id||Object.hasOwn(b,'error')||!Object.hasOwn(b,'result')) return reject('RPC_RESPONSE');
    values.push(b.result);
  }
  const [before,samples,rent,after]=values;
  if(!uint(before)||!uint(after)||after<before||after-before>policy.maxSlotSpan) return reject('SLOT_WINDOW');
  if(!Array.isArray(samples)||samples.length<1||samples.length>150||!uint(rent)||rent===0) return reject('MISSING_COST_DATA');
  const seen=new Set();
  let latest=0,peak=0n;
  for(const s of samples) {
    if(!uint(s?.slot)||!uint(s?.prioritizationFee)||s.slot>after||after-s.slot>policy.maxHistorySlots||seen.has(s.slot)) return reject('SAMPLE');
    seen.add(s.slot);latest=Math.max(latest,s.slot);peak=max(peak,BigInt(s.prioritizationFee));
  }
  if(after-latest>policy.maxSampleLag) return reject('STALE_SAMPLES');
  const price=max(peak,BigInt(policy.microLamportsFloor));
  const compute=(price*BigInt(policy.computeUnitLimit)+999999n)/1000000n;
  const signature=BigInt(policy.signatureCount)*BigInt(policy.lamportsPerSignature);
  const reserve=max(BigInt(rent),BigInt(policy.priorDepositFloorLamports))*BigInt(policy.standardAccountCount);
  return {status:'SUPPLIED_RPC_DIAGNOSTIC_ONLY',method:'solana-rpc-cost-sensitivity-v1',policy,receipts,evaluatedAt,
    sourceMode:'SUPPLIED_UNAUTHENTICATED',slotWindow:{before,after,latest},sampleCount:samples.length,
    peakObservedMicroLamportsPerCU:String(peak),modelledMicroLamportsPerCU:String(price),
    modelledComputeFeeLamports:String(compute),modelledSignatureFeeLamports:String(signature),
    reportedMinimumPer165ByteAccountLamports:String(rent),modelledDepositReserveLamports:String(reserve),
    partialScenarioLamports:String(signature+compute+reserve),separateTipLamports:null,
    routeSpecific:false,depositRefundModelled:false,guaranteedUpperBound:false,completeExecutionCost:false,
    fillAllowed:false,qualification:'NONE',netRealizedPnl:null};
}
