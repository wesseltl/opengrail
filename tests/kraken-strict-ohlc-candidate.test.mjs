import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KrakenFeedError,parseKrakenOhlc} from '../scripts/kraken-market-data-core.mjs';
import {parseKrakenOhlcStrictCandidate} from '../scripts/kraken-market-data-strict-ohlc.mjs';

// Invented provider-shaped observations only, not authentic SOL/EUR prices.
const symbol='SOL/EUR',start=1767225600,at='2026-01-01T00:05:01.000Z';
const row=(open,high,low,close,time=start)=>[time,open,high,low,close,'100','1',2];
const response=first=>({error:[],result:{[symbol]:[first,row('100','101','99','100',start+300)],last:start+300}});
const parse=(fn,raw)=>fn(raw,symbol,'5m',at);
const invalid=error=>error instanceof KrakenFeedError&&error.code==='INVALID_OHLC';

test('candidate rejects raw decimal inversions that legacy rounding accepts',()=>{
 for(const first of [
  row('100.00000000000000002','100.00000000000000001','99','100'),
  row('100','101','100.00000000000000002','100.00000000000000001'),
  row('0.00000001','0.0000000100000000000000001','0.000000009','0.0000000100000000000000002')
 ]){
  const raw=response(first);assert.equal(parse(parseKrakenOhlc,raw).bars.length,1);
  assert.throws(()=>parse(parseKrakenOhlcStrictCandidate,raw),invalid);
 }
});
test('candidate preserves admitted equivalent decimals and small valid prices',()=>{
 for(const first of [row('000100.00','100.000','100','100.0'),row('0.00000001','0.00000002','0.000000009','0.000000011')]){
  const raw=response(first),before=JSON.stringify(raw);
  assert.deepEqual(parse(parseKrakenOhlcStrictCandidate,raw),parse(parseKrakenOhlc,raw));
  assert.equal(JSON.stringify(raw),before);
 }
});
test('candidate checks the omitted current candle without promoting it',()=>{
 const raw=response(row('100','101','99','100'));
 raw.result[symbol][1]=row('100.00000000000000002','100.00000000000000001','99','100',start+300);
 assert.equal(parse(parseKrakenOhlc,raw).bars.length,1);
 assert.throws(()=>parse(parseKrakenOhlcStrictCandidate,raw),invalid);
});
test('legacy validation still rejects malformed provider decimals before candidate comparison',()=>{
 const raw=response(row('1e-8','100','1','10'));
 assert.throws(()=>parse(parseKrakenOhlcStrictCandidate,raw),invalid);
});
