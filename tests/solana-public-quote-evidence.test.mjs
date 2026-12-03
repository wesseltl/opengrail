import {test} from "node:test";
import assert from "node:assert/strict";
import {publicRequest, inspectObservation} from "../scripts/solana-public-quote-evidence.mjs";

function fixtureCases() {
  const sol="So11111111111111111111111111111111111111112", token="11111111111111111111111111111112", pair="11111111111111111111111111111113";
  const policy={maxAgeMs:1000,minPoolUsd:10000,maxImpactBps:100};
  const q=publicRequest("QUOTE",{inputMint:sol,outputMint:token,amount:"10000000"});
  const body={inputMint:sol,outputMint:token,inAmount:q.amount,outAmount:"50000000",otherAmountThreshold:"49000000",swapMode:"ExactIn",transaction:null,taker:null,requestId:"synthetic-1",routePlan:[{}],priceImpact:0.2,feeMint:token,feeBps:20,signatureFeeLamports:5000,prioritizationFeeLamports:0};
  const receive=(b,more={})=>({requestedAt:1000,receivedAt:1100,httpStatus:200,body:JSON.stringify(b),...more});
  const inspect=(b,more)=>inspectObservation(q,receive(b,more),policy);
  const pool=publicRequest("POOL",{mint:token});
  const p={chainId:"solana",pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}};
  const cases=[
    ["fixed GET URL contains no taker",()=>q.url==="https://api.jup.ag/swap/v2/order?inputMint="+sol+"&outputMint="+token+"&amount=10000000"],
    ["retains fee mint and missing fee as null",()=>{const r=inspect(body);return r.status==="QUOTE_EVIDENCE_ONLY"&&r.feeMint===token&&r.networkFees.rentFeeLamports===null&&r.networkFees.prioritizationFeeLamports==="0"&&!r.fillAllowed&&r.providerObservedAt===null&&r.evidence.rawBody===JSON.stringify(body)}],
    ["wrong amount",()=>inspect({...body,inAmount:"999"}).reason==="EXACT_INPUT"],
    ["missing route",()=>inspect({...body,routePlan:[]}).reason==="NO_ROUTE_OR_AMOUNT"],
    ["stale receipt",()=>inspect(body,{receivedAt:2001}).reason==="RECEIPT_TIME"],
    ["HTTP error remains evidence",()=>{const r=inspect({error:"synthetic"},{httpStatus:401});return r.reason==="HTTP_STATUS"&&r.evidence.httpStatus===401}],
    ["expired quote",()=>inspect({...body,expireAt:"1970-01-01T00:00:01.050Z"}).reason==="EXPIRED"],
    ["transaction refused",()=>inspect({...body,transaction:"synthetic"}).reason==="NOT_QUOTE_ONLY"],
    ["invalid fee mint",()=>inspect({...body,feeMint:pair}).reason==="FEE_DENOMINATION"],
    ["impact percent is not ratio",()=>inspect({...body,priceImpact:1.01}).reason==="IMPACT"],
    ["exact direct SOL pool screen",()=>inspectObservation(pool,receive([p]),policy).status==="SCREENED_POOL_ONLY"],
    ["pool does not imply a fill",()=>inspectObservation(pool,receive([p]),policy).fillAllowed===false],
    ["missing liquidity rejected",()=>inspectObservation(pool,receive([{...p,liquidity:null}]),policy).reason==="NO_SCREENED_POOL"],
    ["wrong mint rejected even if pool liquid",()=>inspectObservation(pool,receive([{...p,baseToken:{address:pair}}]),policy).reason==="NO_SCREENED_POOL"],
    ["redirected URL cannot be used",()=>{try{inspectObservation({...q,url:"https://example.invalid"},receive(body),policy);return false}catch(e){return e.message==="REQUEST_BINDING"}}]
  ];
  return cases;
}

for(const [name, run] of fixtureCases()) test(name,()=>assert.equal(run(),true));
