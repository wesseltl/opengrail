// Read-only candidate: no wallet, signing, order execution or fill permission.
import {publicRequest, inspectObservation} from './solana-public-quote-evidence.mjs';
import {open} from 'node:fs/promises';
import {assertFeeCapRequest} from './solana-paper-fee-cap-request.mjs';

const SOL = 'So11111111111111111111111111111111111111112';
const MAX_BYTES = 524288;

export async function fetchReceipt(request, {fetcher = fetch, clock = Date.now, timeoutMs = 10000} = {}) {
  if (JSON.stringify(publicRequest(request.kind, request)) !== JSON.stringify(request)) throw Error('REQUEST_BINDING');
  return fetchCanonicalReceipt(request,{fetcher,clock,timeoutMs});
}

// Separate versioned request policy; the legacy binding stays unchanged.
export async function fetchFeeCapReceipt(request, {fetcher, clock = Date.now, timeoutMs = 10000} = {}) {
  const expected=assertFeeCapRequest(request);
  if(typeof fetcher!=='function'||fetcher===fetch) throw Error('FEE_CAP_PUBLIC_TRANSPORT_DISABLED');
  return {request:expected,receipt:await fetchCanonicalReceipt(expected,{fetcher,clock,timeoutMs})};
}

async function fetchCanonicalReceipt(request,{fetcher,clock,timeoutMs}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw Error('TIMEOUT');
  const requestedAt = clock();
  let httpStatus = null, body = '', failure = null, cacheAgeSeconds = null;
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetcher(request.url, {method:'GET', redirect:'error', credentials:'omit', cache:'no-store', signal, headers:{accept:'application/json'}});
    httpStatus = response.status;
    // Receipt time alone does not establish that an intermediary supplied fresh data.
    // Refuse a successful response with any positive or malformed HTTP Age.
    const age = response.headers.get('age');
    if (httpStatus === 200 && age !== null && !/^0+$/.test(age)) {
      cacheAgeSeconds = /^[0-9]+$/.test(age) && Number.isSafeInteger(Number(age)) ? Number(age) : null;
      if (response.body) void response.body.cancel().catch(()=>{});
      throw Error('HTTP_CACHE_AGE');
    }
    if (!response.body) throw Error('NO_BODY');
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', {fatal:true});
    let total = 0;
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) throw Error('BODY_BOUND');
        body += decoder.decode(value, {stream:true});
      }
      body += decoder.decode();
    } catch (error) {
      await reader.cancel().catch(()=>{});
      throw error;
    } finally { reader.releaseLock(); }
  } catch (error) {
    const code = error?.cause?.code;
    failure = error?.message === 'HTTP_CACHE_AGE' ? 'HTTP_CACHE_AGE' : error?.message === 'BODY_BOUND' ? 'BODY_BOUND' : signal.aborted || error?.name === 'TimeoutError' ? 'TIMEOUT' : ['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET'].includes(code) ? code : 'TRANSPORT';
    body = ''; // Never admit a partial response.
  }
  return {requestedAt, receivedAt:clock(), httpStatus, body, failure, ...(failure==='HTTP_CACHE_AGE'?{cacheAgeSeconds}:{})};
}

// A fresh journal per run; exclusive creation prevents overwrite/retry ambiguity.
// The caller chooses a private local path, not a production or repository path.
export async function runEvidenceAttempt({path, tokenMint, entryAmount, policy, fetcher = fetch, clock = Date.now, timeoutMs = 10000}) {
  const pool = publicRequest('POOL', {mint:tokenMint});
  const buy = publicRequest('QUOTE', {inputMint:SOL, outputMint:tokenMint, amount:entryAmount});
  // Validate policy before any I/O using an intentionally rejected receipt.
  inspectObservation(pool, {requestedAt:0, receivedAt:1, httpStatus:0, body:''}, policy);
  const fixedPolicy = {maxAgeMs:policy.maxAgeMs,minPoolUsd:policy.minPoolUsd,maxImpactBps:policy.maxImpactBps};
  const journal = await open(path, 'wx', 0o600);
  let seq = 0;
  const append = async record => {
    await journal.writeFile(JSON.stringify({seq:++seq,...record})+'\n');
    await journal.sync();
  };
  const observe = async request => {
    await append({kind:'REQUEST', request});
    const receipt = await fetchReceipt(request, {fetcher,clock,timeoutMs});
    const inspection = receipt.failure ? {status:'REJECTED',reason:receipt.failure,fillAllowed:false} : inspectObservation(request,receipt,fixedPolicy);
    await append({kind:'OBSERVATION',request,receipt,inspection});
    return inspection;
  };
  try {
    await append({kind:'START',method:'solana-evidence-v4',tokenMint,entryAmount,policy:fixedPolicy,qualification:'NONE'});
    const screened = await observe(pool);
    let status = 'POOL_REJECTED';
    if (screened.status === 'SCREENED_POOL_ONLY') {
      const quote = await observe(buy);
      status = quote.status === 'QUOTE_EVIDENCE_ONLY' ? 'BUY_EVIDENCE_ONLY' : 'BUY_QUOTE_REJECTED';
    }
    const result = {status,closedTrades:0,netRealizedPnl:null,fillAllowed:false};
    await append({kind:'END',result});
    return result;
  } finally { await journal.close(); }
}
