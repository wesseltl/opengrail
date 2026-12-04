// Quote-only sensitivity scenario, never an admission or execution cost model.
// Do not consume this result in the fill bridge or performance reports.
export const FEE_SCENARIO = Object.freeze({
  id:'solana-no-taker-network-stress-v2',
  sourceDate:'2026-12-04',
  signatureCount:2,
  lamportsPerSignature:5000,
  computeUnitLimit:1400000,
  microLamportsPerComputeUnit:100000,
  standardTokenAccounts:2,
  accountDataBytes:165,
  accountOverheadBytes:128,
  rentLamportsPerByte:5080,
  feeSource:'https://solana.com/developers/docs/core/fees/fee-structure',
  computeSource:'https://solana.com/developers/docs/core/fees/compute-budget',
  rentSource:'https://solana.com/developers/docs/core/rent',
  priorityAndTipsSource:'https://developers.jup.ag/docs/api-reference/swap/order'
});
const fields=['signatureFeeLamports','prioritizationFeeLamports','rentFeeLamports'];
const p=FEE_SCENARIO;
const floors=[BigInt(p.signatureCount)*BigInt(p.lamportsPerSignature),
  (BigInt(p.computeUnitLimit)*BigInt(p.microLamportsPerComputeUnit)+999999n)/1000000n,
  BigInt(p.standardTokenAccounts)*BigInt(p.accountDataBytes+p.accountOverheadBytes)*BigInt(p.rentLamportsPerByte)];

// Only diagnostic observations that passed the quote inspector or were rejected
// specifically for the v19 signature minimum can have a sensitivity scenario.
// No estimate is admitted as evidence; raw amounts remain separately recorded.
export function feeScenario({request,receipt,inspection}) {
  if(request?.kind!=='QUOTE'||request.provider!=='JUPITER_SWAP_V2'||receipt?.failure||receipt?.httpStatus!==200||
    !(inspection?.status==='QUOTE_EVIDENCE_ONLY'||(inspection?.status==='REJECTED'&&inspection.reason==='SIGNATURE_FEE_BELOW_MINIMUM'))) return null;
  let body;
  try {body=JSON.parse(receipt.body);} catch {return null;}
  if(body?.router!=='metis'||body.gasless!==false||body.transaction!==null||body.taker!=null||
    body.inputMint!==request.inputMint||body.outputMint!==request.outputMint||body.inAmount!==request.amount) return null;
  const components={};
  let total=0n;
  for(const [i,key] of fields.entries()) {
    const raw=body[key];
    // Missing and explicit zero are distinct. Malformed data remains invalid,
    // rather than being repaired by a sensitivity assumption.
    if(raw!=null&&(!Number.isSafeInteger(raw)||raw<0)) return null;
    const reported=raw==null?null:BigInt(raw);
    const modelled=reported===null||reported<floors[i];
    const amount=modelled?floors[i]:reported;
    components[key]={reportedLamports:reported===null?null:String(reported),scenarioLamports:String(amount),
      provenance:modelled?'MODELLED_SCENARIO_FLOOR':'REPORTED_QUOTE_ONLY'};
    total+=amount;
  }
  // Jupiter's reported priority amount can include tips; our compute-price
  // scenario does not establish those tips. Never infer a separate zero or
  // add another tip to the reported aggregate.
  const coverage={priorityAndTips:components.prioritizationFeeLamports.provenance==='MODELLED_SCENARIO_FLOOR'
    ?'MODELLED_COMPUTE_FEE_ONLY_TIPS_UNKNOWN':'REPORTED_COMBINED_UNVERIFIED',
    separateTipLamports:null,rent:'DEPOSIT_ASSUMED_NOT_REFUNDED',completeExecutionCost:false};
  return {method:p.id,assumptions:p,qualification:'NONE',kind:'NETWORK_COST_SENSITIVITY_ONLY',
    requestId:body.requestId,requestedAt:receipt.requestedAt,receivedAt:receipt.receivedAt,
    inputMint:request.inputMint,outputMint:request.outputMint,inputAmount:request.amount,
    components,coverage,totalScenarioLamports:String(total),includesTradeFees:false,rentRefundAssumed:false,
    guaranteedUpperBound:false,fillAllowed:false,netRealizedPnl:null};
}
