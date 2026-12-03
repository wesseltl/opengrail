// Isolated synthetic research candidate; no network, signing or order APIs.
export function evaluateSolanaRoundTrip(config, events) {
  const BPS = 10000n;
  const keys = (value, names) => value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.keys(value).length === names.length &&
    names.every(name => Object.hasOwn(value, name));
  const amount = value => {
    if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,29})$/.test(value)) throw Error("AMOUNT");
    return BigInt(value);
  };
  const time = value => Number.isSafeInteger(value) && value >= 0;
  const bps = value => Number.isInteger(value) && value >= 0 && value <= 10000;
  const mint = value => {
    if (typeof value !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
    let n = 0n;
    const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    for (const c of value) n = n * 58n + BigInt(alphabet.indexOf(c));
    let bytes = 0;
    for (; n; n >>= 8n) bytes++;
    return bytes + (value.match(/^1*/)[0].length) === 32;
  };
  if (!keys(config, ["baseMint","tokenMint","initialCash","entryAmount","startAt","endAt","maxAgeMs","maxImpactBps","slippageBps"]) ||
      !mint(config.baseMint) || !mint(config.tokenMint) || config.baseMint === config.tokenMint ||
      !time(config.startAt) || !time(config.endAt) || config.endAt <= config.startAt ||
      !time(config.maxAgeMs) || config.maxAgeMs < 1 || config.maxAgeMs > 60000 ||
      !bps(config.maxImpactBps) || !bps(config.slippageBps) || config.slippageBps >= 10000 ||
      !Array.isArray(events) || events.length > 128) throw Error("CONFIG");
  const initial = amount(config.initialCash), entry = amount(config.entryAmount);
  if (entry === 0n || entry > initial) throw Error("CONFIG");
  let cash = initial, inventory = 0n, bought = false, closed = false, boughtAt = null;
  let networkFees = 0n, realized = null, lastReceived = config.startAt;
  const audit = [];
  const equitySamples = [{receivedAt:config.startAt,equity:initial.toString(),kind:"START"}];
  let peak = initial, sampledDrawdown = 0n, acceptedMarks = 0, rejectedMarks = 0;
  const sample = (receivedAt, equity, kind) => {
    if (equity > peak) peak = equity;
    // Round up to a basis point; do not convert atomic quantities to floating point.
    const decline = ((peak-equity)*BPS+peak-1n)/peak;
    if (decline > sampledDrawdown) sampledDrawdown = decline;
    equitySamples.push({receivedAt,equity:equity.toString(),kind});
  };
  for (const event of events) {
    let code = "INVALID_QUOTE";
    try {
      if (!keys(event, ["side","intentAt","observedAt","receivedAt","inputMint","outputMint","inAmount","outAmount","minOutAmount","liquidityCapIn","networkFeeBase","tradeFeeIn","impactBps","routeAvailable"])) throw Error(code);
      if (!time(event.receivedAt) || event.receivedAt <= lastReceived || event.receivedAt > config.endAt) throw Error("RECEIPT_ORDER");
      lastReceived = event.receivedAt;
      if (!time(event.intentAt) || !time(event.observedAt) ||
          event.intentAt < config.startAt || event.observedAt <= event.intentAt ||
          event.receivedAt < event.observedAt ||
          event.receivedAt - event.intentAt > config.maxAgeMs) throw Error("STALE_OR_EARLY");
      if (event.side !== "BUY" && event.side !== "SELL" && event.side !== "MARK") throw Error("SIDE");
      const buy = event.side === "BUY";
      if (closed || (buy ? bought : !bought || event.intentAt < boughtAt)) throw Error("POSITION_STATE");
      if (event.inputMint !== (buy ? config.baseMint : config.tokenMint) ||
          event.outputMint !== (buy ? config.tokenMint : config.baseMint)) throw Error("MINT_MISMATCH");
      const input = amount(event.inAmount), output = amount(event.outAmount), min = amount(event.minOutAmount);
      const cap = amount(event.liquidityCapIn), network = amount(event.networkFeeBase), trade = amount(event.tradeFeeIn);
      if (input !== (buy ? entry : inventory) || input === 0n) throw Error("EXACT_INPUT");
      if (event.routeAvailable !== true || input > cap || !bps(event.impactBps) ||
          event.impactBps > config.maxImpactBps || trade >= input ||
          output === 0n || min === 0n || min > output) throw Error("UNEXECUTABLE_QUOTE");
      // Quoted output already includes DEX fee and impact. Haircut is additional adverse slippage.
      const fill = output * (BPS - BigInt(config.slippageBps)) / BPS;
      if (fill < min || fill === 0n) throw Error("SLIPPAGE_LIMIT");
      // Network fees must be payable before either hypothetical swap.
      if (cash < network + (buy ? input : 0n)) throw Error("CASH_LIMIT");
      if (event.side === "MARK") {
        // A mark is a validated hypothetical full exit, not a transaction.
        sample(event.receivedAt,cash+fill-network,"LIQUIDATION_MARK");
        acceptedMarks++;
      } else if (buy) {
        cash -= input + network; inventory = fill; bought = true; boughtAt = event.receivedAt;
      } else {
        cash += fill - network; inventory = 0n; closed = true; realized = cash - initial;
        sample(event.receivedAt,cash,"CLOSE");
      }
      if (event.side !== "MARK") networkFees += network;
      audit.push({status:event.side === "MARK"?"VALUED_NOT_FILLED":"FILLED_SIMULATION",side:event.side,receivedAt:event.receivedAt,
        input:input.toString(),output:fill.toString(),inputMint:event.inputMint,outputMint:event.outputMint,
        includedTradeFeeIn:trade.toString(),networkFeeBase:network.toString(),
        extraSlippageOut:(output-fill).toString(),declaredImpactBps:event.impactBps});
      continue;
    } catch (error) {
      const known = ["AMOUNT","INVALID_QUOTE","RECEIPT_ORDER","STALE_OR_EARLY","SIDE","POSITION_STATE","MINT_MISMATCH","EXACT_INPUT","UNEXECUTABLE_QUOTE","SLIPPAGE_LIMIT","CASH_LIMIT"];
      code = known.includes(error.message) ? error.message : "INVALID_QUOTE";
    }
    if (event?.side === "MARK") rejectedMarks++;
    audit.push({status:"REJECTED",code});
  }
  return {method:"solana-paper-roundtrip-candidate-v2",qualification:"NONE",
    initialCash:initial.toString(),cash:cash.toString(),inventory:inventory.toString(),
    baseMint:config.baseMint,tokenMint:config.tokenMint,
    status:closed?"CLOSED":bought?"OPEN_UNVALUED":"NO_ENTRY",closedTrades:closed?1:0,
    netRealizedPnl:realized===null?null:realized.toString(),networkFeesBase:networkFees.toString(),
    cashBenchmarkPnl:"0",excessPnlVsCash:realized===null?null:realized.toString(),
    windowMs:config.endAt-config.startAt,maxDrawdown:null,
    sampledMaxDrawdownBps:acceptedMarks?Number(sampledDrawdown):null,
    markCoverage:acceptedMarks && !rejectedMarks?"SAMPLED_ONLY":"INCOMPLETE",
    acceptedMarks,rejectedMarks,equitySamples,audit};
}
