import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectRpcCostEvidence} from '../scripts/solana-paper-rpc-cost-collector.mjs';
import {replayRpcCostJournal,replayRpcCostFile} from '../scripts/solana-paper-rpc-cost-replay.mjs';
const values=[1000,[{slot:999,prioritizationFee:100001}],1600000,1002];
async function fixture(t,denial=false) {
  const root=await mkdtemp(join(tmpdir(),'og-rpc-replay-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const path=join(root,'rpc.jsonl');let now=1000,calls=0;
  const result=await collectRpcCostEvidence({path,clock:()=>++now,fetcher:async(url,options)=>{
    calls++;const {id}=JSON.parse(options.body);
    return denial?new Response('denied',{status:403}):new Response(JSON.stringify({jsonrpc:'2.0',id,result:values[id-1]}));
  }});
  const text=await readFile(path,'utf8'),rows=()=>text.trimEnd().split('\n').map(JSON.parse);
  return {path,result,text,rows,calls};
}
const encode=rows=>rows.map(x=>JSON.stringify(x)).join('\n')+'\n';
test('actual collector file replays without elevating fixture evidence',async t=>{
  const f=await fixture(t),r=await replayRpcCostFile(f.path);
  assert.equal(f.calls,4);assert.equal(r.status,'REPLAY_MATCH');assert.equal(r.receiptCount,4);
  assert.equal(r.declaredSourceMode,'INJECTED_FIXTURE_OR_TRANSPORT');assert.equal(r.inspectionStatus,'SUPPLIED_RPC_DIAGNOSTIC_ONLY');
  assert.equal(r.providerAuthenticated,false);assert.equal(r.fillAllowed,false);assert.equal(r.netRealizedPnl,null);
  assert.equal(await readFile(f.path,'utf8'),f.text);
});
test('retained denial is reproducible failure not success',async t=>{
  const f=await fixture(t,true),r=replayRpcCostJournal(f.text);
  assert.equal(f.calls,1);assert.equal(r.status,'REPLAY_MATCH');assert.equal(r.inspectionStatus,'REJECTED');assert.equal(r.inspectionReason,'HTTP_STATUS');
  const rows=f.rows();rows.splice(3,0,{seq:4,kind:'REQUEST',request:rows[1].request});rows[4].seq=5;
  assert.equal(replayRpcCostJournal(encode(rows)).status,'INVALID');
});
test('modified raw response or terminal cost is refused',async t=>{
  const f=await fixture(t);
  for(const mutate of [rows=>{rows[4].receipt.body=rows[4].receipt.body.replace('100001','100002');},rows=>{rows.at(-1).result.inspection.partialScenarioLamports='0';},rows=>{rows.at(-1).result.fillAllowed=true;}]) {
    const rows=f.rows();mutate(rows);assert.equal(replayRpcCostJournal(encode(rows)).reason,'RESULT_MISMATCH');
  }
});
test('missing end and torn line stay incomplete; no inferred fill',async t=>{
  const f=await fixture(t),rows=f.rows(),r=replayRpcCostJournal(encode(rows.slice(0,-1))+'{"seq":10');
  assert.equal(r.status,'INCOMPLETE');assert.equal(r.partialLine,true);assert.equal(r.fillAllowed,false);
  assert.equal(replayRpcCostJournal(f.text.trimEnd()).status,'INCOMPLETE');
});
test('wrong request, duplicate key, sequence gap and trailing record rejected',async t=>{
  const f=await fixture(t);let rows=f.rows();rows[1].request.params=[];assert.equal(replayRpcCostJournal(encode(rows)).reason,'REQUEST');
  rows=f.rows();rows[2].seq=3+1;assert.equal(replayRpcCostJournal(encode(rows)).reason,'RECORD_ENCODING');
  assert.equal(replayRpcCostJournal(f.text.replace('"seq":1,','"seq":1,"seq":1,')).reason,'RECORD_ENCODING');
  assert.equal(replayRpcCostJournal(f.text+'{}').reason,'AFTER_END');
  assert.equal(replayRpcCostJournal('x'.repeat(4*1024*1024+1)).reason,'JOURNAL_BOUND');
});
