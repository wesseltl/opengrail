// Candidate admission for a future, separately versioned market-data method.
// Do not substitute this into sampled-kraken-rest-v1 or its replay verifier.
import {KrakenFeedError,parseKrakenOhlc} from './kraken-market-data-core.mjs';

// The legacy parser has already validated the bounded decimal strings.
function compareDecimal(a,b){
 const [aw,af='']=a.split('.'),[bw,bf='']=b.split('.'),ai=BigInt(aw),bi=BigInt(bw);
 if(ai!==bi)return ai<bi?-1:1;
 const width=Math.max(af.length,bf.length),left=af.padEnd(width,'0'),right=bf.padEnd(width,'0');
 return left===right?0:left<right?-1:1;
}

/** Only call with parsed, plain provider JSON, as with the existing normalizer.
 * Returns the same normalized representation for admitted rows. This checks
 * raw OHLC ordering before it is lost to binary floating-point rounding; it
 * does not introduce exact-decimal accounting or authenticate market data.
 */
export function parseKrakenOhlcStrictCandidate(raw,symbol,timeframe,pollReceivedAt){
 const parsed=parseKrakenOhlc(raw,symbol,timeframe,pollReceivedAt);
 for(const row of raw.result[symbol]){
  const [,open,high,low,close]=row;
  if(compareDecimal(low,open)>0||compareDecimal(low,close)>0||compareDecimal(high,open)<0||compareDecimal(high,close)<0||compareDecimal(low,high)>0)throw new KrakenFeedError('INVALID_OHLC');
 }
 return parsed;
}
