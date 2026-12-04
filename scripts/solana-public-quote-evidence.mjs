// Read-only evidence candidate. No network calls, transaction construction or simulated fills.
function isMint(s) {
  if(typeof s!=="string"||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n=0n, bytes=0;
  for(const c of s) n=n*58n+BigInt(alphabet.indexOf(c));
  for(;n;n>>=8n) bytes++;
  return bytes+s.match(/^1*/)[0].length===32;
}

// Solana token amounts and lamport balances are unsigned 64-bit integers.
function atomic(s) { return typeof s==="string"&&/^[1-9][0-9]{0,19}$/.test(s)&&BigInt(s)<=18446744073709551615n; }

export function publicRequest(kind, input) {
  const sol="So11111111111111111111111111111111111111112";
  if(kind==="POOL") {
    if(!isMint(input?.mint)||input.mint===sol) throw Error("MINT");
    return {provider:"DEX_SCREENER",kind,mint:input.mint,url:"https://api.dexscreener.com/token-pairs/v1/solana/"+input.mint};
  }
  if(kind!=="QUOTE"||!isMint(input?.inputMint)||!isMint(input?.outputMint)||input.inputMint===input.outputMint||
     (input.inputMint!==sol&&input.outputMint!==sol)||!atomic(input.amount)) throw Error("REQUEST");
  const {inputMint,outputMint,amount}=input;
  return {provider:"JUPITER_SWAP_V2",kind,inputMint,outputMint,amount,url:"https://api.jup.ag/swap/v2/order?inputMint="+inputMint+"&outputMint="+outputMint+"&amount="+amount};
}

export function inspectObservation(request, receipt, policy) {
  const sol="So11111111111111111111111111111111111111112";
  const expected=publicRequest(request.kind,request);
  if(JSON.stringify(expected)!==JSON.stringify(request)) throw Error("REQUEST_BINDING");
  if(!Number.isSafeInteger(policy?.maxAgeMs)||policy.maxAgeMs<1||policy.maxAgeMs>60000||
     !Number.isFinite(policy.minPoolUsd)||policy.minPoolUsd<=0||
     !Number.isInteger(policy.maxImpactBps)||policy.maxImpactBps<0||policy.maxImpactBps>10000) throw Error("POLICY");
  if(typeof receipt?.body!=="string"||receipt.body.length>524288) throw Error("BODY_BOUND");
  const evidence={request,requestedAt:receipt.requestedAt,receivedAt:receipt.receivedAt,httpStatus:receipt.httpStatus,rawBody:receipt.body};
  const reject=reason=>({status:"REJECTED",reason,evidence,fillAllowed:false});
  if(!Number.isSafeInteger(receipt.requestedAt)||receipt.requestedAt<0||!Number.isSafeInteger(receipt.receivedAt)||
     receipt.receivedAt<=receipt.requestedAt||receipt.receivedAt-receipt.requestedAt>policy.maxAgeMs) return reject("RECEIPT_TIME");
  if(receipt.httpStatus!==200) return reject("HTTP_STATUS");
  let body;
  try {body=JSON.parse(receipt.body);} catch {return reject("JSON");}
  if(request.kind==="POOL") {
    if(!Array.isArray(body)||body.length>512) return reject("POOL_SCHEMA");
    const pools=body.filter(p=>p?.chainId==="solana"&&isMint(p.pairAddress)&&
      ((p.baseToken?.address===request.mint&&p.quoteToken?.address===sol)||(p.baseToken?.address===sol&&p.quoteToken?.address===request.mint))&&
      typeof p.liquidity?.usd==="number"&&Number.isFinite(p.liquidity.usd)&&p.liquidity.usd>=policy.minPoolUsd)
      .map(p=>({pairAddress:p.pairAddress,liquidityUsd:p.liquidity.usd}));
    if(!pools.length) return reject("NO_SCREENED_POOL");
    // Bind each eligible pool address to exactly one Solana record before
    // admission; filtering first must not hide contradictory liquidity or mints.
    const counts=new Map();
    for(const p of body) if(p?.chainId==="solana"&&isMint(p.pairAddress))
      counts.set(p.pairAddress,(counts.get(p.pairAddress)??0)+1);
    if(pools.some(p=>counts.get(p.pairAddress)!==1)) return reject("AMBIGUOUS_POOL_ID");
    return {status:"SCREENED_POOL_ONLY",pools,evidence,providerObservedAt:null,fillAllowed:false};
  }
  if(!body||typeof body!=="object"||Array.isArray(body)||body.error||body.errorMessage||body.errorCode!=null||
     body.transaction!==null||body.taker!=null) return reject("NOT_QUOTE_ONLY");
  if(body.inputMint!==request.inputMint||body.outputMint!==request.outputMint||body.inAmount!==request.amount||body.swapMode!=="ExactIn") return reject("EXACT_INPUT");
  if(!atomic(body.outAmount)||!atomic(body.otherAmountThreshold)||BigInt(body.otherAmountThreshold)>BigInt(body.outAmount)||
     !Array.isArray(body.routePlan)||body.routePlan.length===0||body.routePlan.length>64) return reject("NO_ROUTE_OR_AMOUNT");
  // A single route leg cannot allocate only part of the exact input. Keep legacy
  // fixtures with one omitted weight, but never accept contradictory explicit weights.
  if(body.routePlan.length===1) {
    const leg=body.routePlan[0];
    if(leg&&((Object.hasOwn(leg,"bps")&&leg.bps!==10000)||
       (Object.hasOwn(leg,"percent")&&leg.percent!==100))) return reject("DIRECT_ROUTE_WEIGHT");
    const swap=leg?.swapInfo;
    if(swap&&((Object.hasOwn(swap,"inAmount")&&!atomic(swap.inAmount))||
       (Object.hasOwn(swap,"outAmount")&&!atomic(swap.outAmount)))) return reject("DIRECT_ROUTE_AMOUNT");
  }
  if(typeof body.requestId!=="string"||!body.requestId||body.requestId.length>256) return reject("REQUEST_ID");
  if(body.expireAt!=null&&(typeof body.expireAt!=="string"||!Number.isFinite(Date.parse(body.expireAt))||Date.parse(body.expireAt)<=receipt.receivedAt)) return reject("EXPIRED");
  if(typeof body.priceImpact!=="number"||!Number.isFinite(body.priceImpact)||Math.abs(body.priceImpact)*100>policy.maxImpactBps) return reject("IMPACT");
  if(![request.inputMint,request.outputMint].includes(body.feeMint)||!Number.isInteger(body.feeBps)||body.feeBps<0||body.feeBps>10000) return reject("FEE_DENOMINATION");
  if(body.platformFee!=null&&Object.hasOwn(body.platformFee,"amount")&&
     body.platformFee.amount!=="0"&&!atomic(body.platformFee.amount)) return reject("PLATFORM_FEE_AMOUNT");
  // Platform fee is a component of the total rate, already included in the quote.
  // Validate explicit metadata here, including quote-only diagnostics, rather
  // than allowing a signature-fee refusal to mask contradictory denominations.
  const platform=body.platformFee;
  if(platform!=null&&(typeof platform!=="object"||Array.isArray(platform)||
     (platform.amount!=="0"&&!atomic(platform.amount))||platform.feeMint!==body.feeMint||
     !Number.isInteger(platform.feeBps)||platform.feeBps<0||platform.feeBps>body.feeBps))
    return reject("PLATFORM_FEE_SCHEMA");
  if(atomic(platform?.amount)) {
    if(platform.feeBps===0||body.feeBps===0) return reject("PLATFORM_FEE_CONTRADICTION");
    const fee=BigInt(platform.amount),platformRate=BigInt(platform.feeBps);
    if(body.feeMint===request.inputMint) {
      const input=BigInt(body.inAmount);
      // Ceiling is deliberately conservative about rounding of the platform rate.
      const upper=(input*platformRate+9999n)/10000n;
      if(fee>=input||fee>upper) return reject("PLATFORM_FEE_CONTRADICTION");
    } else {
      // Model quoted output as net of total proportional fees. Recover the
      // gross basis using the TOTAL rate, then bound only the platform component.
      const net=BigInt(body.outAmount),denominator=10000n-BigInt(body.feeBps);
      if(denominator<=0n) return reject("PLATFORM_FEE_CONTRADICTION");
      const upper=(net*platformRate+denominator-1n)/denominator;
      if(fee>upper) return reject("PLATFORM_FEE_CONTRADICTION");
    }
  }
  // No taker was supplied. A named payer cannot be attributed to our synthetic
  // account; do not model sponsored or ambiguous costs as its own debit.
  // Absent/null payer metadata is still unverified, not proof of actual fees.
  if(body.router==="metis"&&body.gasless===false&&
     ["signatureFeePayer","prioritizationFeePayer","rentFeePayer"].some(k=>body[k]!=null))
    return reject("UNBOUND_FEE_PAYER");
  // Only the non-gasless Metis path is modelled. A real swap needs at least
  // one signature (currently 5000 lamports); a lower quote-only estimate is
  // not proof of zero cost. Never invent a replacement or a paper fill.
  if(body.router==="metis"&&body.gasless===false&&Number.isSafeInteger(body.signatureFeeLamports)&&
     body.signatureFeeLamports>=0&&body.signatureFeeLamports<5000) return reject("SIGNATURE_FEE_BELOW_MINIMUM");
  const feeFields=["signatureFeeLamports","prioritizationFeeLamports","rentFeeLamports"];
  const networkFees=Object.fromEntries(feeFields.map(k=>[k,Number.isSafeInteger(body[k])&&body[k]>=0?String(body[k]):null]));
  return {status:"QUOTE_EVIDENCE_ONLY",evidence,providerObservedAt:null,requestId:body.requestId,
    inAmount:body.inAmount,outAmount:body.outAmount,minOutAmount:body.otherAmountThreshold,
    feeMint:body.feeMint,feeBps:body.feeBps,platformFee:body.platformFee??null,networkFees,
    gasless:typeof body.gasless==="boolean"?body.gasless:null,
    fillAllowed:false};
}
