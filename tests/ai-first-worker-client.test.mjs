import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createWorkerClient,isLocalEditorOrigin,isTerminalJob,makeAutoRequest,LOCAL_WORKER_URL} from '../lib/ai-first/worker-client.mjs'
import {projectTimeline} from '../lib/ai-first/timeline-bridge.mjs'
const token='x'.repeat(43),origin='http://localhost:3000'
const id='11223344-1234-4567-8123-123456789012'
const job={jobId:id,status:'running',phase:'render',events:[]}
const json=body=>new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}})
function setup(response){
  const requests=[]
  const fetchImpl=async(url,options)=>{requests.push({url,...options});return typeof response==='function'?response(url,options):response}
  return {client:createWorkerClient({token,origin,fetchImpl}),requests}
}
test('loopback origin and token only: remote, malformed and path injection rejected before fetch',async()=>{
  for(const bad of ['https://editup.example','http://localhost.evil:3000','http://127.0.0.1@evil:3000','https://localhost:3000','http://localhost:3000/path','http://localhost:3000/']){
    assert.equal(isLocalEditorOrigin(bad),false)
    assert.throws(()=>createWorkerClient({token,origin:bad}),/localmente/)
  }
  assert.equal(isLocalEditorOrigin(origin),true)
  assert.equal(isLocalEditorOrigin('http://127.0.0.1:3000'),true)
  assert.throws(()=>createWorkerClient({token:'bad',origin}),/token/)
  const {client,requests}=setup(json(job))
  await assert.rejects(client.getJob('../secret'),/Identificador/)
  assert.equal(requests.length,0)
})
test('auto request only accepts explicit relative paths, bound duration and permitted format',()=>{
  const input={projectId:'job-test',format:{width:1080,height:1920,fps:30},paths:['videos/a.mp4','videos/b.mov'],brief:'Melhores falas',durationSeconds:60,language:'pt'}
  const req=makeAutoRequest(input)
  assert.equal(req.maxDurationTicks,5_400_000)
  assert.deepEqual(req.assets,[{id:'asset-1',path:'videos/a.mp4'},{id:'asset-2',path:'videos/b.mov'}])
  for(const bad of ['../secret.mp4','C:\\secret.mp4','https://example.invalid/video.mp4','.editup-ai-first/jobs/video.mp4'])
    assert.throws(()=>makeAutoRequest({...input,paths:[bad]}))
  assert.throws(()=>makeAutoRequest({...input,durationSeconds:601}))
  assert.throws(()=>makeAutoRequest({...input,paths:['a.mp4','a.mp4']}))
})
test('all requests fixed local endpoint, no redirect, cookies or token in URL; paid consent required',async()=>{
  const {client,requests}=setup(()=>json(job))
  await assert.rejects(client.submitAuto({},false),/Autorize/)
  assert.equal(requests.length,0)
  const req=makeAutoRequest({projectId:'test',format:{width:320,height:240,fps:30},paths:['a.mp4'],brief:'Corte',durationSeconds:5})
  const a=await client.submitAuto(req,true)
  assert.equal(a.status,'running')
  await client.getJob(id)
  await client.cancelJob(id)
  for(const r of requests){
    assert.ok(r.url.startsWith(LOCAL_WORKER_URL+'/v1/'))
    assert.equal(r.url.includes(token),false)
    assert.equal(r.headers.Authorization,'Bearer '+token)
    assert.equal(r.credentials,'omit')
    assert.equal(r.redirect,'error')
    assert.equal(r.referrerPolicy,'no-referrer')
    assert.equal(r.cache,'no-store')
  }
  assert.equal(requests[0].url,LOCAL_WORKER_URL+'/v1/auto-jobs')
  assert.equal(JSON.parse(requests[0].body).allowPaid,true)
  assert.equal(requests[2].body,undefined)
  assert.equal(requests[2].method,'POST')
})
test('HTTP and malformed responses do not expose raw sensitive payloads',async()=>{
  const failed=setup(new Response('SECRET',{status:403})).client
  await assert.rejects(failed.getJob(id),e=>e.message.includes('recusou')&&!e.message.includes('SECRET'))
  await assert.rejects(setup(json({...job,jobId:'other'})).client.getJob(id),/outro job/)
  const safe=await setup(json({...job,error:'SECRET'})).client.getJob(id)
  assert.equal(safe.error,undefined)
  assert.equal(isTerminalJob('failed'),true)
  assert.equal(isTerminalJob('running'),false)
})
test('only validated timeline and exact SHA-256 MP4 bytes can download',async()=>{
  const video=Buffer.from('generated test bytes')
  const sha=createHash('sha256').update(video).digest('hex')
  const done={...job,status:'succeeded',phase:'complete',result:{jobId:id,sha256:sha,bytes:video.length,durationFrames:30,needsVisualReview:true}}
  const manifest={version:1,timebase:90000,projectId:'p',revision:1,format:{fps:30,width:320,height:240,fit:'cover'},assets:[{id:'source',path:'a.mp4'}],cuts:[{id:'one',assetId:'source',inTick:0,outTick:90000}]}
  const timeline=projectTimeline(manifest,[{id:'source',sha256:sha,durationSeconds:1,hasAudio:false}])
  const {client}=setup(url=>url.endsWith('/video')?new Response(video,{headers:{'Content-Type':'video/mp4'}}):url.endsWith('/timeline')?json(timeline):json(done))
  const completed=await client.getJob(id)
  assert.equal(completed.result.needsVisualReview,true)
  assert.equal(await (await client.getVideo(completed)).text(),video.toString())
  assert.equal(JSON.parse(await (await client.getTimeline(id)).text()).projectId,'p')
  await assert.rejects(setup(new Response('bad bytes',{headers:{'Content-Type':'video/mp4'}})).client.getVideo(completed),/hash esperado/)
  await assert.rejects(setup(json({...timeline,clips:[{...timeline.clips[0],code:'evil'}]})).client.getTimeline(id),/alterações/)
})
