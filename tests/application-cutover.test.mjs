import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import apply from '../api/apply.js'
import { reviewedPair, intakeDestination, publicProject, team, hqProject } from '../release/route.js'
import { confirmedReceipt } from '../shared/application-receipt.js'

const key = randomUUID()
const receipt = {success:true, submissionKey:key, application:{id:randomUUID(),applicationNumber:'APP-0101',submittedAt:new Date().toISOString()}}
const host = 'trsp-headquarters-abc123def-scott-anderson-s-projects.vercel.app'
const deployment = {id:'dpl_fixture',url:host,projectId:hqProject,team:{id:team},target:'production',readyState:'READY',gitSource:{sha:'a'.repeat(40)}}
const payload = {firstName:'Erin',lastName:'Lawson',email:'erin@example.invalid',phone:'202-555-0151',city:'Denver',
  preferredContact:'Email',cancerTreated:'Prefer to discuss',clearanceStatus:'I have medical clearance',restorationGoal:'Walk with my family.',consent:true}

test('release preparation pins one ready HQ revision in its verified environment', () => {
  const verify = (d, env='production') => reviewedPair(d,env,deployment.id,deployment.gitSource.sha)
  const pair = verify(deployment)
  const env = {VERCEL_PROJECT_ID:publicProject,VERCEL_ENV:'production',HEADQUARTERS_INTAKE_URL:'https://'+host+'/api/applications/public-intake'}
  assert.equal(intakeDestination(env,pair),env.HEADQUARTERS_INTAKE_URL)
  for(const change of [{projectId:'other'},{team:{id:'other'}},{id:'dpl_other'},{gitSource:{sha:'b'.repeat(40)}},{url:'other.vercel.app'},
    {target:null},{customEnvironmentId:'custom'},{readyState:'BUILDING'}]) assert.throws(()=>verify({...deployment,...change}))
  for(const change of [{HEADQUARTERS_INTAKE_URL:'https://unapproved.example/'},{VERCEL_ENV:'preview'},{VERCEL_PROJECT_ID:'other'},{VERCEL_TARGET_ENV:'custom'}]) assert.equal(intakeDestination({...env,...change},pair),null)
  assert.equal(intakeDestination(env,null),null)
  const preview=verify({...deployment,target:null},'preview')
  assert.equal(intakeDestination({...env,VERCEL_ENV:'preview'},preview),env.HEADQUARTERS_INTAKE_URL)
})

test('only a specific committed receipt matches the request',()=>{
  assert.ok(confirmedReceipt(receipt,key))
  for (const other of [null,{}, {success:true}, {...receipt,submissionKey:randomUUID()},
    ...[{id:null},{applicationNumber:'missing'},{submittedAt:'yesterday'}].map(v=>({...receipt,application:{...receipt.application,...v}}))])
    assert.ok(!confirmedReceipt(other,key))
})

test('pause, failed transport and malformed replies cannot acknowledge a submission',async t=>{
  const original = process.env
  process.env={TRSP_STAGING_PAIR:'current',TRSP_PUBLIC_INTAKE_SECRET:'fictional',HEADQUARTERS_INTAKE_URL:'http://127.0.0.1:58431/api/applications/public-intake'}
  t.after(()=>{process.env=original})
  let upstream, calls=0
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url,process.env.HEADQUARTERS_INTAKE_URL)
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
  process.env={TRSP_STAGING_PAIR:'current',TRSP_PUBLIC_INTAKE_SECRET:'fictional',HEADQUARTERS_INTAKE_URL:'http://127.0.0.1:58431/api/applications/public-intake'}
  t.after(()=>{process.env=previous})
  const admitted=Promise.withResolvers(),release=Promise.withResolvers()
  let forwarded=0
  t.mock.method(globalThis,'fetch',async()=>{forwarded++;admitted.resolve();await release.promise;return Response.json(receipt,{status:201})})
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
