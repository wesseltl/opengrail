// Offline cost comparison of a verified diagnostic journal, not a fill or cost model.
import {createHash} from 'node:crypto';
import {replayFeeCapSeries} from './solana-paper-fee-cap-replay.mjs';

const reported=v=>Number.isSafeInteger(v)&&v>=0?String(v):null;

export function reportFeeCapSeries(jsonl) {
  const verified=replayFeeCapSeries(jsonl);
  const rows=jsonl.slice(0,-1).split('\n').map(JSON.parse);
  const quotes=rows.filter(r=>r.kind==='OBSERVATION'&&r.request.base);
  const baselines=new Map();
  const cases=verified.result.cases.map((diagnostic,index)=>{
    const {request,receipt}=quotes[index];
    const body=JSON.parse(receipt.body);
    const {caseId,direction,control,requestId,reportedCombinedLamports}=diagnostic;
    const {inputMint,outputMint,amount}=request.base;
    const baseline=baselines.get(direction);
    if(caseId==='A') baselines.set(direction,{amount,reportedCombinedLamports});
    const sameInputAmount=baseline?amount===baseline.amount:null;
    const matched=control==='SAME_ROUTE_AND_MODE'&&sameInputAmount===true;
    // These are asynchronous receipts even when route metadata and input match.
    const comparison=caseId==='A'?'BASELINE':matched?'MATCHED_INPUT_AND_REPORTED_ROUTE':
      'NOT_MATCHED';
    const combined=BigInt(reportedCombinedLamports);
    const params=new URL(request.url).searchParams;
    const requestedCombined=caseId==='A'?null:BigInt(params.get('priorityFeeLamports'))+BigInt(params.get('jitoTipLamports'));
    const requestedRelation=requestedCombined===null?'NOT_REQUESTED':combined<requestedCombined?'BELOW_REQUESTED_SUM':
      combined===requestedCombined?'AT_REQUESTED_SUM':'ABOVE_REQUESTED_SUM';
    const signature=reported(body.signatureFeeLamports),rent=reported(body.rentFeeLamports);
    return {caseId,direction,requestId,inputMint,outputMint,inputAmount:amount,quotedOutputAmount:body.outAmount,
      requestedAt:receipt.requestedAt,receivedAt:receipt.receivedAt,control,sameInputAmount,comparison,
      descriptiveCombinedDeltaLamports:matched?String(combined-BigInt(baseline.reportedCombinedLamports)):null,
      requestedBroadcastFeeType:params.get('broadcastFeeType'),requestedCombinedLamports:requestedCombined===null?null:String(requestedCombined),
      reportedCombinedLamports,requestedRelation,reportedSignatureLamports:signature,
      signatureStatus:signature===null?'UNAVAILABLE':BigInt(signature)<5000n?'BELOW_MINIMUM':'REPORTED_UNVERIFIED',
      reportedRentLamports:rent,rentStatus:rent===null?'UNAVAILABLE':'REPORTED_UNVERIFIED',
      separateTipLamports:null,feeMint:body.feeMint,feeBps:body.feeBps,platformFee:body.platformFee??null,
      actualExecutionCostLamports:null};
  });
  return {method:'solana-fee-cap-report-v1',journalSha256:createHash('sha256').update(jsonl,'utf8').digest('hex'),
    sourceMode:verified.result.sourceMode,providerAuthenticated:false,comparisonCausal:false,
    reverseAmountBasis:'RAW_FORWARD_QUOTE_OUTPUT_NOT_INVENTORY',cases,completeExecutionCost:false,
    qualification:'NONE',fillAllowed:false,closedTrades:0,netRealizedPnl:null};
}
