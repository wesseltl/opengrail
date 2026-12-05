import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {runPaperWorker} from '../scripts/solana-paper-worker.mjs';

const config={tokenMint:'11111111111111111111111111111112',entryAmount:'10000000',initialCash:'20000000',intervalMs:60000,maxTicks:1,durationMs:600000};
async function directory(t) {
  const path=await mkdtemp(join(tmpdir(),'og-cost-gate-'));
  t.after(()=>rm(path,{recursive:true,force:true}));
  return path;
}
test('default transport refuses before creating evidence, even with custom timing',async t=>{
  const path=await directory(t);
  // Aborted signal makes the pre-change negative control network-free too.
  for(const timing of [{},{clock:()=>1000,wait:async()=>{},accountWait:async()=>{}}]) {
    await assert.rejects(runPaperWorker({directory:path,config,signal:AbortSignal.abort(),...timing}),/PUBLIC_COST_EVIDENCE_INCOMPLETE/);
    assert.deepEqual(await readdir(path),[]);
  }
});
test('CLI cannot start a public trial while costs are unverified',async t=>{
  const path=await directory(t);
  // Replace the default transport in the child so a regression cannot reach a provider.
  const preload='data:text/javascript,'+encodeURIComponent("globalThis.fetch=async()=>{process.stderr.write('UNEXPECTED_NETWORK\\n');throw Error('UNEXPECTED_NETWORK');};");
  const result=spawnSync(process.execPath,['--import',preload,'scripts/solana-paper-worker.mjs',path,config.tokenMint,config.entryAmount,config.initialCash,
    String(config.intervalMs),String(config.maxTicks),String(config.durationMs)],{encoding:'utf8',env:{},timeout:5000});
  assert.equal(result.status,1);
  assert.match(result.stderr,/WORKER_STOPPED_UNVERIFIED PUBLIC_COST_EVIDENCE_INCOMPLETE/);
  assert.doesNotMatch(result.stderr,/UNEXPECTED_NETWORK/);
  assert.deepEqual(await readdir(path),[]);
});
test('injected fixture preflight remains available and explicitly labelled',async t=>{
  const path=await directory(t);let calls=0;
  const result=await runPaperWorker({directory:path,config,signal:AbortSignal.abort(),fetcher:async()=>{calls++;throw Error('UNEXPECTED_NETWORK');}});
  assert.equal(result.reason,'STOP_REQUESTED');assert.equal(result.sourceMode,'INJECTED_FIXTURE_OR_TRANSPORT');
  assert.equal(result.attempted,0);assert.equal(calls,0);
  const rows=(await readFile(join(path,'worker.jsonl'),'utf8')).trimEnd().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(x=>x.kind),['START','END']);assert.deepEqual(await readdir(join(path,'account')),[]);
});
