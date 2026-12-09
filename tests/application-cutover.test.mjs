import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import apply from '../api/apply.js'
import { intakeCaller } from '../release/route.js'
import { confirmedReceipt } from '../shared/application-receipt.js'

const key = randomUUID()
const receipt = {success:true, submissionKey:key, application:{id:randomUUID(),applicationNumber:'APP-0101',submittedAt:new Date().toISOString()}}
const project = 'prj_O0C3CuMsu7zn0TFCGb9vwnxnqdmH'
const sandbox = 'https://sjsvmfiftyxjedmrnezh.supabase.co/functions/v1/application-intake'
const production = 'https://xfwbthdvgdmoovhsobex.supabase.co/functions/v1/application-intake'
const localEnv = {TRSP_STAGING_PAIR:'current',SANDBOX_APPLICATION_CALLER_SECRET:'a'.repeat(64),VERCEL_OIDC_TOKEN:'fixture-identity'}
const payload = {firstName:'Erin',lastName:'Lawson',email:'erin@example.invalid',phone:'202-555-0151',city:'Denver',
  preferredContact:'Email',cancerTreated:'Prefer to discuss',clearanceStatus:'I have medical clearance',restorationGoal:'Walk with my family.',consent:true}

test('each environment selects only its fixed function, scoped credential and caller identity', () => {
  const env = {VERCEL_PROJECT_ID:project, VERCEL_ENV:'production', PRODUCTION_APPLICATION_CALLER_SECRET:'b'.repeat(64),
    SANDBOX_APPLICATION_CALLER_SECRET:'a'.repeat(64), HEADQUARTERS_INTAKE_URL:'https://unused.invalid',VERCEL_OIDC_TOKEN:'wrong-source'}
  const headers = {'x-vercel-oidc-token':'platform-identity', 'x-trsp-caller-identity':'user-input'}
  const current = intakeCaller(env, headers)
  assert.equal(current.url, production)
  assert.deepEqual(current.headers, {'x-trsp-intake-secret':env.PRODUCTION_APPLICATION_CALLER_SECRET, 'x-trsp-caller-identity':'platform-identity'})
  const preview = intakeCaller({...env,VERCEL_ENV:'preview'}, headers)
  assert.equal(preview.url, sandbox)
  assert.equal(preview.headers['x-trsp-intake-secret'],env.SANDBOX_APPLICATION_CALLER_SECRET)
  for(const change of [{VERCEL_PROJECT_ID:'other'},{VERCEL_TARGET_ENV:'preview'},{VERCEL_ENV:'custom'},
    {PRODUCTION_APPLICATION_CALLER_SECRET:undefined}]) assert.equal(intakeCaller({...env,...change},headers),null)
  assert.equal(intakeCaller(env,{}),null)
  assert.equal(intakeCaller({...env,VERCEL_ENV:'preview',SANDBOX_APPLICATION_CALLER_SECRET:undefined},headers),null)
  assert.equal(intakeCaller({...localEnv,VERCEL:'1'},headers),null)
  assert.equal(intakeCaller(localEnv,headers).headers['x-trsp-caller-identity'],localEnv.VERCEL_OIDC_TOKEN)
})

test('availability requires an authenticated read-only reply from the expected receiver', async t => {
  const original = process.env
  process.env = {...localEnv}
  t.after(()=>{ process.env = original })
  let upstream
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    assert.equal(url,sandbox)
    assert.equal(init.method,'HEAD')
    assert.equal(init.redirect,'error')
    assert.equal(init.headers['x-trsp-caller-identity'],localEnv.VERCEL_OIDC_TOKEN)
    if (!upstream) throw new Error('offline')
    return upstream
  })
  async function check(expected,status) {
    const res={setHeader(name,value){this[name]=value},status(n){this.code=n;return this},end(){}}
    await apply({method:'HEAD',headers:{}},res)
    assert.equal(res.code,status)
    assert.equal(res['X-TRSP-Intake-State'],expected)
  }
  for(upstream of [null,new Response(null,{status:401}),new Response(null,{status:204})]) await check('unavailable',503)
  upstream=new Response(null,{status:204,headers:{'x-trsp-intake-receiver':'application-intake'}})
  await check('open',204)
})

test('only a specific committed receipt matches the request',()=>{
  assert.ok(confirmedReceipt(receipt,key))
  for (const other of [null,{}, {success:true}, {...receipt,submissionKey:randomUUID()},
    ...[{id:null},{applicationNumber:'missing'},{submittedAt:'yesterday'}].map(v=>({...receipt,application:{...receipt.application,...v}}))])
    assert.ok(!confirmedReceipt(other,key))
})

test('pause, failed transport and malformed replies cannot acknowledge a submission',async t=>{
  const original = process.env
  process.env={...localEnv}
  t.after(()=>{process.env=original})
  let upstream, calls=0
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url,sandbox)
    assert.equal(init.redirect,'error')
    assert.equal(init.headers['X-TRSP-Submission-Key'],key)
    calls++
    if(!upstream) throw new Error('Unavailable')
    return upstream
  })
  let attempt=0
  async function submit(headers={'x-trsp-submission-key':key}) {
    const res={setHeader(){},status(n){this.code=n;return this},json(body){this.body=body}}
    await apply({method:'POST',body:payload,headers,socket:{remoteAddress:'client-'+(++attempt)}},res)
    return res
  }
  process.env.TRSP_INTAKE_PAUSED='true'
  assert.equal((await submit()).body.code,'intake_paused')
  assert.equal(calls,0)
  delete process.env.TRSP_INTAKE_PAUSED
  assert.equal((await submit({})).code,400)
  assert.equal(calls,0)
  for(upstream of [null,new Response('<html/>'),Response.json({}, {status:201}),Response.json(receipt),
    Response.json({...receipt,submissionKey:randomUUID()},{status:201}),new Response(null,{status:401})]){
    const r=await submit();assert.equal(r.code,502);assert.equal(r.body.success,false)
  }
  upstream=Response.json(receipt,{status:201})
  assert.deepEqual((await submit()).body,receipt)
})

test('the pause blocks new requests while an admitted request finishes',async t=>{
  const previous=process.env
  process.env={...localEnv}
  t.after(()=>{process.env=previous})
  const admitted=Promise.withResolvers(),release=Promise.withResolvers()
  let forwarded=0
  t.mock.method(globalThis,'fetch',async(_url,init)=>{
    if(init.method==='HEAD') return new Response(null,{status:204,headers:{'x-trsp-intake-receiver':'application-intake'}})
    forwarded++;admitted.resolve();await release.promise;return Response.json(receipt,{status:201})
  })
  const req={method:'POST',body:payload,headers:{'x-trsp-submission-key':key},socket:{remoteAddress:'drain'}}
  const result=()=>({setHeader(){},status(code){this.code=code;return this},json(body){this.body=body},end(){}})
  const first=result(),newRequest=result(),status=result()
  const inflight=apply(req,first)
  await admitted.promise
  process.env.TRSP_INTAKE_PAUSED='true'
  await apply({method:'HEAD'},status);assert.equal(status.code,503)
  await apply(req,newRequest);assert.equal(newRequest.code,503);assert.equal(forwarded,1)
  release.resolve();await inflight
  assert.equal(first.code,200);assert.deepEqual(first.body,receipt)
  delete process.env.TRSP_INTAKE_PAUSED
  await apply({method:'HEAD'},status);assert.equal(status.code,204)
})
