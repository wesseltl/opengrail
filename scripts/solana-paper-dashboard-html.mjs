// Offline, read-only rendering of the reconciled v10 projection. No server or scripts.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const unknown='Unknown';
function sol(v){
  if(v===null||v===undefined)return unknown;
  const n=BigInt(v), a=n<0n?-n:n;
  return `${n<0n?'-':''}${a/1000000000n}.${String(a%1000000000n).padStart(9,'0')} SOL`;
}
function pct(bps){return bps===null||bps===undefined?unknown:`${Math.floor(bps/100)}.${String(bps%100).padStart(2,'0')}%`;}
const date=t=>Number.isFinite(new Date(t).getTime())?new Date(t).toISOString():unknown;
const cell=v=>`<td>${esc(v??unknown)}</td>`;
const row=values=>`<tr>${values.map(cell).join('')}</tr>`;
const table=(caption,headers,rows)=>`<div class="scroll"><table><caption>${esc(caption)}</caption><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(row).join(''):`<tr><td colspan="${headers.length}">No records</td></tr>`}</tbody></table></div>`;
const field=(label,value)=>`<div><dt>${esc(label)}</dt><dd>${esc(value??unknown)}</dd></div>`;
const sourceLabel=mode=>mode==='PUBLIC_QUOTE_MODEL'?'Public quote model (not independently authenticated)':mode==='INJECTED_FIXTURE_OR_TRANSPORT'?'Injected fixture or transport (not actual-market evidence)':unknown;

export function renderPaperDashboard(view){
  let body;
  if(view.status!=='RECONCILED_TERMINAL_MODEL'||!view.metrics){
    const incomplete=view.status==='INCOMPLETE_OR_ACTIVE';
    body=`<section><h2>${incomplete?'Incomplete or active evidence':'Unverified evidence'}</h2><p>No financial totals can be confirmed. ${incomplete?'A complete terminal journal is required.':'The journal could not be reconciled.'} This does not establish whether the worker is running.</p></section>`;
  }else{
    const m=view.metrics, open=m.inventory!=='0';
    body=`<section><h2>Reconciled terminal model</h2><p>${esc(sourceLabel(view.sourceMode))}. Qualification: none. Worker liveness: unknown. Recorded stop reason: ${esc(view.stopReason)}${view.accountStopReason?` (${esc(view.accountStopReason)})`:''}.</p><p>Mint: <code>${esc(view.tokenMint)}</code></p><p>Window: <time>${esc(date(view.startedAt))}</time> to <time>${esc(date(view.endedAt))}</time> (UTC).</p>${open?'<p class="warning">Open inventory remains. A complete net result is unknown; no sale or valuation is assumed.</p>':''}</section>
<section><h2>Results</h2><dl class="metrics">${[
      ['Initial reserve',sol(m.initialCash)],['Remaining cash (SOL)',sol(m.cash)],['Inventory (atomic token units)',m.inventory],['Closed trades',m.closedTrades],['Net realized P&L',sol(m.netRealizedPnl)],['Closed-trade net P&L',sol(m.closedTradeNetRealizedPnl)],['Open position cost basis',sol(m.openPositionCostBasisLamports)],['Modelled network/rent fees',sol(m.networkFeesLamports)],['Sampled maximum drawdown',pct(m.sampledMaxDrawdownBps)],['Continuous maximum drawdown',unknown],['Accepted / expected marks',`${m.acceptedMarks} / ${m.expectedMarks}`],['Mark coverage',m.markCoverage],['Elapsed time (ms)',m.elapsedMs],['Benchmark P&L (SOL reserve)',sol(m.benchmarkPnl)]
    ].map(([k,v])=>field(k,v)).join('')}</dl><p>Net realized P&L for the complete account is unknown while inventory remains. Closed-trade net P&L excludes the open position; its cost basis includes entry fees and is not a liquidation value. Modelled network/rent fees are already reflected in cash; do not deduct them again. Benchmark: unchanged SOL reserve, not fiat cash. Sampled drawdown covers observed points only; missing marks can hide losses. Modelled results are not evidence of profitability.</p></section>
<section><h2>Attempts</h2>${table('Reconciled attempt outcomes',['Attempt','Start (UTC)','End (UTC)','Position','Reason','Cash (SOL)','Inventory (atomic units)','Net realized P&L','Modelled network/rent','Mark status'],view.attempts.map(a=>[a.attempt,date(a.startedAt),date(a.endedAt),a.position,a.reason,sol(a.cash),a.inventory,sol(a.netRealizedPnl),sol(a.networkFeesLamports),a.markStatus]))}</section>
<section><h2>Equity observations</h2>${table('Sampled equity (not a continuous series)',['Receipt (UTC)','Kind','Equity (SOL)'],view.equitySamples.map(s=>[date(s.receivedAt),s.kind,sol(s.equity)]))}</section>`;
  }
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><title>OpenGrail Solana paper evidence</title><style>
:root{color-scheme:light dark;font:16px/1.5 system-ui,sans-serif}body{max-width:76rem;margin:auto;padding:1rem}header,section{border-bottom:1px solid currentColor;padding:0 0 1rem;margin-bottom:1.5rem}h1,h2{line-height:1.2}code,dd{overflow-wrap:anywhere}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:1rem}.metrics div{border:1px solid currentColor;border-radius:.4rem;padding:.7rem}dt{font-weight:600}dd{margin:0;font-variant-numeric:tabular-nums}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;text-align:left;font-size:.9rem}caption{text-align:left;font-weight:600;padding:.5rem 0}th,td{padding:.5rem;border-bottom:1px solid currentColor;vertical-align:top}th{white-space:nowrap}.warning{font-weight:700;border-left:4px solid currentColor;padding-left:.8rem}
</style></head><body><header><h1>OpenGrail / Solana paper evidence</h1><p>Local simulated trading report — no live orders, no running-status claim. Private export; do not publish automatically.</p></header><main>${body}</main></body></html>\n`;
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(process.argv.length!==3){console.error('Usage: node scripts/solana-paper-dashboard-html.mjs PRIVATE_WORKER_DIR');process.exitCode=2;}
  else {
    const {readPaperDashboard}=await import('./solana-paper-dashboard.mjs');
    const view=await readPaperDashboard(process.argv[2]);
    process.stdout.write(renderPaperDashboard(view));
    if(view.status!=='RECONCILED_TERMINAL_MODEL')process.exitCode=1;
  }
}
