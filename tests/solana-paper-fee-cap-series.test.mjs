import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runFeeCapSeries} from '../scripts/solana-paper-fee-cap-series.mjs';
import {fetchReceipt,fetchFeeCapReceipt} from '../scripts/solana-paper-evidence-runner.mjs';
import {feeCapRequest} from '../scripts/solana-paper-fee-cap-request.mjs';

const sol='So11111111111111111111111111111111111111112',token='11111111111111111111111111111112';
const pair='11111111111111111111111111111113';
const pool=[{chainId:'solana',pairAddress:pair,baseToken:{address:token},quoteToken:{address:sol},liquidity:{usd:20000}}];
async function setup(t,mutate=(body)=>({body}),advance=2100) {
  const root=await mkdtemp(join(tmpdir(),'fee-cap-test-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const path=join(root,'journal.jsonl'),calls=[];let at=1000;
  const fetcher=async (url,options)=>{
    const u=new URL(url),q=u.searchParams,n=calls.length;calls.push({url,options,at});at++;
    const buy=q.get('inputMint')===sol;
    const body=n===0?pool:{inputMint:q.get('inputMint'),outputMint:q.get('outputMint'),inAmount:q.get('amount'),
      outAmount:buy?String(50000000+n):'9900000',otherAmountThreshold:buy?'49000000':'9800000',
      requestId:'synthetic-'+n,swapMode:'ExactIn',transaction:null,router:'metis',mode:'manual',gasless:false,
      routePlan:[{bps:10000,swapInfo:{ammKey:pair,label:'fixture',inputMint:q.get('inputMint'),outputMint:q.get('outputMint')}}],
      priceImpact:0.2,feeMint:q.get('outputMint'),feeBps:20,signatureFeeLamports:0,prioritizationFeeLamports:150000,rentFeeLamports:0};
    const response=mutate(body,n);return new Response(JSON.stringify(response.body),{status:response.status??200,headers:response.headers});
  };
  const options={path,tokenMint:token,fetcher,clock:()=>at,wait:async()=>{at+=advance;}};
  const run=()=>runFeeCapSeries(options);
  const journal=async()=> (await readFile(path,'utf8')).trim().split('\n').map(JSON.parse);
  return {run,journal,calls,path,options};
}

test('actual series entry: pool, A/B/C both directions, exact raw reverse, bound receipts and no fill',async t=>{
  const s=await setup(t),result=await s.run(),records=await s.journal();
  assert.equal(result.status,'OBSERVED_QUOTE_SERIES_ONLY');assert.equal(result.cases.length,6);assert.equal(result.netRealizedPnl,null);assert.equal(result.closedTrades,0);
  assert.equal(s.calls.length,7);assert.equal((await stat(s.path)).mode&0o777,0o600);
  assert.deepEqual(records.map(x=>x.seq),records.map((_,i)=>i+1));
  const obs=records.filter(x=>x.kind==='OBSERVATION');assert.equal(obs.length,7);
  for(let n=1;n<7;n++){
    const {url,options,at}=s.calls[n],u=new URL(url),q=u.searchParams;
    assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');
    assert.equal(q.has('taker'),false);assert.equal(q.get('broadcastFeeType'),n<3?null:n<5?'maxCap':'exactFee');
    assert.equal(q.get('priorityFeeLamports'),n<3?null:'140000');assert.equal(q.get('jitoTipLamports'),n<3?null:'10000');
    assert.equal(obs[n].request.url,url);assert.equal(obs[n].receipt.requestedAt,at);assert.ok(at-obs[n-1].receipt.receivedAt>=2100);
    assert.equal(q.get('amount'),n%2?'10000000':JSON.parse(obs[n-1].receipt.body).outAmount);
    assert.equal(obs[n].inspection.baseInspectionReason,'SIGNATURE_FEE_BELOW_MINIMUM');assert.equal(obs[n].inspection.fillAllowed,false);
  }
  assert.ok(result.cases.every(x=>x.reportedCombinedLamports==='150000'&&!x.fillAllowed));
  assert.deepEqual(result.cases.map(x=>x.control),['BASELINE','BASELINE',...Array(4).fill('SAME_ROUTE_AND_MODE')]);
  await assert.rejects(s.run(),/EEXIST/);assert.equal(s.calls.length,7);assert.deepEqual(await s.journal(),records);
});
test('baseline pool failure or denial stops before Jupiter; later denial stops the series',async t=>{
  for(const status of [403,429,401]){
    const s=await setup(t,(body,n)=>({body,status:n===0?status:200}));assert.equal((await s.run()).reason,'PROVIDER_ACCESS_OR_RATE_LIMIT');assert.equal(s.calls.length,1);
    const later=await setup(t,(body,n)=>({body,status:n===3?status:200}));assert.equal((await later.run()).reason,'PROVIDER_ACCESS_OR_RATE_LIMIT');assert.equal(later.calls.length,4);
  }
  const empty=await setup(t,(body,n)=>({body:n===0?[]:body}));assert.equal((await empty.run()).reason,'NO_SCREENED_POOL');assert.equal(empty.calls.length,1);
});
test('baseline quote rejected, duplicate IDs, wrong reverse amount and missing cost stop',async t=>{
  for(const [n,patch,reason] of [[1,{transaction:'synthetic'},'NOT_QUOTE_ONLY'],[1,{signatureFeePayer:token},'UNBOUND_FEE_PAYER'],[2,{requestId:'synthetic-1'},'REUSED_QUOTE_ID'],[2,{inAmount:'1'},'EXACT_INPUT'],[3,{prioritizationFeeLamports:null},'COMBINED_COST_UNAVAILABLE'],[5,{prioritizationFeeLamports:0},'EXACT_COMBINED_BELOW_REQUESTED']]){
    const s=await setup(t,(body,i)=>({body:i===n?{...body,...patch}:body}));assert.equal((await s.run()).reason,reason);assert.equal(s.calls.length,n+1);
  }
});
test('early cadence, expired forward and cached response cannot advance series',async t=>{
  const early=await setup(t,undefined,2099);assert.equal((await early.run()).reason,'SERIES_CADENCE');assert.equal(early.calls.length,1);
  const stale=await setup(t,(body,n)=>({body:n===1?{...body,expireAt:new Date(4000).toISOString()}:body}));assert.equal((await stale.run()).reason,'FORWARD_DIAGNOSTIC_EXPIRED');assert.equal(stale.calls.length,2);
  const cached=await setup(t,(body,n)=>({body,headers:n===1?{age:'1'}:{}}));assert.equal((await cached.run()).reason,'HTTP_CACHE_AGE');assert.equal(cached.calls.length,2);
});
test('zero maxCap remains diagnostic; changed mode/unknown route never establishes a controlled comparison',async t=>{
  const s=await setup(t,(body,n)=>({body:n===3?{...body,mode:'ultra',prioritizationFeeLamports:0}:n===4?{...body,routePlan:[{}]}:body}));
  const r=await s.run();assert.equal(r.status,'OBSERVED_QUOTE_SERIES_ONLY');assert.equal(r.cases[2].control,'ROUTE_OR_MODE_CHANGED');assert.equal(r.cases[2].reportedCombinedLamports,'0');assert.equal(r.cases[3].control,'UNVERIFIED_ROUTE_IDENTITY');assert.equal(r.completeExecutionCost,false);
});
test('transport refuses changed URL and default fetch; legacy canonical boundary remains strict',async t=>{
  const s=await setup(t),request=feeCapRequest('B',{inputMint:sol,outputMint:token,amount:'10000000'});
  await assert.rejects(fetchFeeCapReceipt({...request,url:request.url+'&taker='+token},{fetcher:s.options.fetcher}),/FEE_CAP_REQUEST_BINDING/);
  await assert.rejects(fetchFeeCapReceipt(request),/PUBLIC_TRANSPORT_DISABLED/);
  await assert.rejects(fetchReceipt({...request.base,url:request.url},{fetcher:s.options.fetcher}),/REQUEST_BINDING/);
  await assert.rejects(runFeeCapSeries({...s.options,fetcher:fetch}),/PUBLIC_TRANSPORT_DISABLED/);assert.equal(s.calls.length,0);
});
