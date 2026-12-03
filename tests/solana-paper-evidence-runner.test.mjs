import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runEvidenceAttempt,fetchReceipt} from '../scripts/solana-paper-evidence-runner.mjs';
import {publicRequest} from '../scripts/solana-public-quote-evidence.mjs';

const sol='So11111111111111111111111111111111111111112';
const token='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const policy={maxAgeMs:1000,minPoolUsd:10000,maxImpactBps:100};
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
const quote={inputMint:sol,outputMint:token,inAmount:'10000000',outAmount:'50000000',otherAmountThreshold:'49000000',swapMode:'ExactIn',transaction:null,requestId:'synthetic-1',routePlan:[{}],priceImpact:0.2,feeMint:token,feeBps:20,signatureFeeLamports:5000,prioritizationFeeLamports:0};
const response=(body,status=200)=>new Response(JSON.stringify(body),{status});
async function scenario(t,replies) {
  const dir=await mkdtemp(join(tmpdir(),'og-solana-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'journal.jsonl');
  let now=1000;
  const calls=[];
  const args={path,tokenMint:token,entryAmount:'10000000',policy,clock:()=>++now,fetcher:async(url,options)=>{
    calls.push({url,options});
    const next=replies.shift();
    if (!next) throw Error('unexpected request');
    if (next instanceof Error) throw next;
    return next;
  }};
  const result=await runEvidenceAttempt(args);
  const raw=await readFile(path,'utf8');
  return {result,raw,records:raw.trimEnd().split('\n').map(JSON.parse),calls,args};
}

test('screen then exact keyless quote, retained before terminal result',async t=>{
  const {result,records,calls}=await scenario(t,[response(pool),response(quote)]);
  assert.deepEqual(result,{status:'BUY_EVIDENCE_ONLY',closedTrades:0,netRealizedPnl:null,fillAllowed:false});
  assert.deepEqual(records.map(r=>r.kind),['START','REQUEST','OBSERVATION','REQUEST','OBSERVATION','END']);
  assert.deepEqual(records.map(r=>r.seq),[1,2,3,4,5,6]);
  assert.equal(records[4].receipt.body,JSON.stringify(quote));
  assert.equal(records[4].inspection.networkFees.rentFeeLamports,null);
  assert.equal(calls[1].url,publicRequest('QUOTE',{inputMint:sol,outputMint:token,amount:'10000000'}).url);
  for(const {options} of calls){assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.deepEqual(options.headers,{accept:'application/json'});}
});
test('insufficient liquidity prevents quote',async t=>{
  const r=await scenario(t,[response([])]);
  assert.equal(r.result.status,'POOL_REJECTED');assert.equal(r.calls.length,1);
});
test('HTTP failure preserved without a fill',async t=>{
  const r=await scenario(t,[response(pool),response({error:'fixture'},401)]);
  assert.equal(r.result.status,'BUY_QUOTE_REJECTED');assert.equal(r.records[4].receipt.httpStatus,401);assert.equal(r.records[4].receipt.body,'{"error":"fixture"}');
});
test('DNS failure is retained, no fictitious HTTP status',async t=>{
  const r=await scenario(t,[new TypeError('fetch failed',{cause:{code:'ENOTFOUND'}})]);
  assert.equal(r.records[2].receipt.failure,'ENOTFOUND');assert.equal(r.records[2].receipt.httpStatus,null);assert.equal(r.calls.length,1);
});
test('oversize response rejected without partial body',async t=>{
  const r=await scenario(t,[new Response('x'.repeat(524289))]);
  assert.equal(r.records[2].receipt.failure,'BODY_BOUND');assert.equal(r.records[2].receipt.body,'');
});
test('existing journal never overwritten or fetched again',async t=>{
  const r=await scenario(t,[response([])]);
  await assert.rejects(runEvidenceAttempt(r.args),{code:'EEXIST'});
  assert.equal(await readFile(r.args.path,'utf8'),r.raw);assert.equal(r.calls.length,1);
});
test('foreign endpoint rejected before transport',async()=>{
  const request=publicRequest('POOL',{mint:token});
  await assert.rejects(fetchReceipt({...request,url:'https://example.invalid'},{fetcher:()=>assert.fail('network')}),/REQUEST_BINDING/);
});
