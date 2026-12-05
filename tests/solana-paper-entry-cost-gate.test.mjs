import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPaperWorker} from '../scripts/solana-paper-worker.mjs';
import {runPaperAttempt as sampledAttempt} from '../scripts/solana-paper-sampled-runner.mjs';
import {runPaperAccountTick as sampledAccount} from '../scripts/solana-paper-sampled-account.mjs';
import {runPaperAttempt as legacyAttempt} from '../scripts/solana-paper-quote-bridge.mjs';
import {runPaperAccountTick as legacyAccount} from '../scripts/solana-paper-account-tick.mjs';

const config={tokenMint:'11111111111111111111111111111112',entryAmount:'10000000',initialCash:'20000000',intervalMs:60000,maxTicks:1,durationMs:600000};
async function directory(t){
  const dir=await mkdtemp(join(tmpdir(),'og-entry-gate-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
for(const [name,entry,account] of [
  ['sampled attempt',sampledAttempt,false],
  ['sampled account',sampledAccount,true],
  ['legacy attempt',legacyAttempt,false],
  ['legacy account',legacyAccount,true]
]){
  test(name+' rejects default transport before any journal or account lock',async t=>{
    let requests=0;
    t.mock.method(globalThis,'fetch',async()=>{requests++;return new Response('{}',{status:403});});
    for(const timing of [{},{clock:()=>1000,wait:async()=>{}}]){
      const dir=await directory(t);
      const opts={...config,...timing,...(account?{directory:dir}:{path:join(dir,'attempt.jsonl')})};
      await assert.rejects(entry(opts),/PUBLIC_COST_EVIDENCE_INCOMPLETE/);
      assert.deepEqual(await readdir(dir),[]);
    }
    assert.equal(requests,0);
  });
}
test('direct account refusal preserves retained evidence and an existing quarantine lock',async t=>{
  let requests=0;
  t.mock.method(globalThis,'fetch',async()=>{requests++;return new Response('{}',{status:403});});
  for(const entry of [sampledAccount,legacyAccount]){
    const dir=await directory(t);
    await writeFile(join(dir,'attempt-001.jsonl'),'synthetic retained bytes\n');
    const {mkdir}=await import('node:fs/promises');
    await mkdir(join(dir,'.paper-lock'));
    await assert.rejects(entry({directory:dir,...config}),/PUBLIC_COST_EVIDENCE_INCOMPLETE/);
    assert.deepEqual((await readdir(dir)).sort(),['.paper-lock','attempt-001.jsonl']);
    assert.equal(await readFile(join(dir,'attempt-001.jsonl'),'utf8'),'synthetic retained bytes\n');
  }
  assert.equal(requests,0);
});
test('actual worker still reaches the sampled account with explicit synthetic transport',async t=>{
  const dir=await directory(t);
  let requests=0,now=1000;
  const result=await runPaperWorker({directory:dir,config,clock:()=>++now,
    fetcher:async()=>{requests++;return new Response('{}',{status:403});}});
  assert.equal(result.sourceMode,'INJECTED_FIXTURE_OR_TRANSPORT');
  assert.equal(result.qualification,'NONE');
  assert.equal(result.attempted,1);
  assert.equal(result.reason,'NO_CLOSED_TRADE');
  assert.equal(result.lastResult.closedTrades,0);
  assert.equal(requests,1);
  assert.deepEqual(await readdir(join(dir,'account')),['attempt-001.jsonl']);
});
