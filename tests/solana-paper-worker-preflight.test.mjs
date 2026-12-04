import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {runPaperWorker} from '../scripts/solana-paper-worker.mjs';

const tokenMint='11111111111111111111111111111112';
const max='18446744073709551615',tooLarge='18446744073709551616';
async function setup(t,entryAmount,initialCash=entryAmount) {
  const directory=await mkdtemp(join(tmpdir(),'og-preflight-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let requests=0,now=1000;
  const options={directory,config:{tokenMint,entryAmount,initialCash,intervalMs:60000,maxTicks:1,durationMs:600000},
    clock:()=>++now,fetcher:async()=>{requests++;throw Error('UNEXPECTED_NETWORK');}};
  return {options,requests:()=>requests};
}

test('oversized exact input is rejected before consuming a fresh worker directory even with a pending stop',async t=>{
  const {options,requests}=await setup(t,tooLarge);
  await assert.rejects(runPaperWorker({...options,signal:AbortSignal.abort()}),/WORKER_CONFIG/);
  assert.deepEqual(await readdir(options.directory),[]);assert.equal(requests(),0);
});
test('oversized exact input is rejected before CLI creates any journal',async t=>{
  const {options}=await setup(t,tooLarge);
  const c=options.config;
  const result=spawnSync(process.execPath,['scripts/solana-paper-worker.mjs',options.directory,c.tokenMint,c.entryAmount,c.initialCash,
    String(c.intervalMs),String(c.maxTicks),String(c.durationMs)],{encoding:'utf8',env:{},timeout:5000});
  assert.equal(result.status,1);assert.match(result.stderr,/WORKER_STOPPED_UNVERIFIED WORKER_CONFIG/);
  assert.deepEqual(await readdir(options.directory),[]);
});
test('largest representable exact input survives preflight, without claiming a quote or fill',async t=>{
  const {options,requests}=await setup(t,max);
  const result=await runPaperWorker({...options,signal:AbortSignal.abort()});
  assert.equal(result.reason,'STOP_REQUESTED');assert.equal(result.attempted,0);assert.equal(requests(),0);
  const records=(await readFile(join(options.directory,'worker.jsonl'),'utf8')).trimEnd().split('\n').map(JSON.parse);
  assert.deepEqual(records.map(x=>x.kind),['START','END']);assert.equal(records[0].config.entryAmount,max);
  assert.deepEqual(await readdir(join(options.directory,'account')),[]);
});
test('rejected configuration leaves the root reusable for a corrected configuration',async t=>{
  const {options,requests}=await setup(t,tooLarge);
  await assert.rejects(runPaperWorker({...options,signal:AbortSignal.abort()}),/WORKER_CONFIG/);
  const result=await runPaperWorker({...options,config:{...options.config,entryAmount:'10000000',initialCash:'20000000'},signal:AbortSignal.abort()});
  assert.equal(result.reason,'STOP_REQUESTED');assert.equal(result.attempted,0);assert.equal(requests(),0);
});
