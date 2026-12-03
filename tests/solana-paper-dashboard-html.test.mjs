import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderPaperDashboard} from '../scripts/solana-paper-dashboard-html.mjs';

const view=()=>({status:'RECONCILED_TERMINAL_MODEL',sourceMode:'INJECTED_FIXTURE_OR_TRANSPORT',stopReason:'TICK_LIMIT',tokenMint:'synthetic',startedAt:1000,endedAt:2000,metrics:{initialCash:'20000000',cash:'18873000',inventory:'0',closedTrades:2,netRealizedPnl:'-1127000',networkFeesLamports:'32000',sampledMaxDrawdownBps:2108,acceptedMarks:2,expectedMarks:2,markCoverage:'SAMPLED_ONLY',elapsedMs:1000,benchmarkPnl:'0'},attempts:[{attempt:1,startedAt:1000,endedAt:1500,position:'CLOSED',reason:'EXIT',cash:'18873000',inventory:'0',netRealizedPnl:'-1127000',networkFeesLamports:'32000',markStatus:'VALUED_NOT_FILLED'}],equitySamples:[{receivedAt:1000,kind:'START',equity:'20000000'}]});

test('terminal projection preserves loss, exact SOL units, sampled risk and source limits',()=>{
  const html=renderPaperDashboard(view());
  for(const s of ['-0.001127000 SOL','0.000032000 SOL','21.08%','2 / 2','not fiat cash','not actual-market evidence','Worker liveness: unknown','Continuous maximum drawdown','1970-01-01T00:00:01.000Z'])assert.ok(html.includes(s),s);
  assert.match(html,/default-src 'none'/);assert.doesNotMatch(html,/<script\b|<form\b|https?:\/\//i);
});
test('open inventory retains unknown result and unvalued state',()=>{
  const v=view();Object.assign(v.metrics,{inventory:'49750000',netRealizedPnl:null,sampledMaxDrawdownBps:null,acceptedMarks:0,expectedMarks:1,markCoverage:'INCOMPLETE',closedTrades:0});
  const html=renderPaperDashboard(v);assert.match(html,/Open inventory remains/);assert.match(html,/Net realized P&amp;L<\/dt><dd>Unknown/);assert.match(html,/Sampled maximum drawdown<\/dt><dd>Unknown/);assert.match(html,/49750000/);
});
test('unavailable evidence never renders stale financial totals or infers worker liveness',()=>{
  for(const status of ['INCOMPLETE_OR_ACTIVE','UNVERIFIED_EVIDENCE']){
    const html=renderPaperDashboard({...view(),status});assert.match(html,/No financial totals can be confirmed/);assert.doesNotMatch(html,/Net realized P&amp;L|0\.018873000/);assert.match(html,/does not establish whether the worker is running/);
  }
});
test('all dynamic labels are escaped; atomic SOL conversion avoids Number rounding',()=>{
  const v=view();v.tokenMint='<img src=x onerror=alert(1)>';v.attempts[0].reason='</td><script>alert(1)</script>';v.metrics.cash='999999999999999999999999999999';
  const html=renderPaperDashboard(v);assert.doesNotMatch(html,/<img|<script/);assert.match(html,/&lt;img/);assert.match(html,/999999999999999999999\.999999999 SOL/);
});

test('out-of-range timestamp is not presented as a fabricated date',()=>{
  const v=view();v.startedAt=Number.MAX_SAFE_INTEGER;
  assert.match(renderPaperDashboard(v),/Window: <time>Unknown<\/time>/);
});
