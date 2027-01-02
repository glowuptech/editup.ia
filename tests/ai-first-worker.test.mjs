import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,symlink,readFile,appendFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import {startLocalWorker} from '../lib/ai-first/worker/index.mjs'

const run=promisify(execFile), origin='http://localhost:3000'
let root,outside,worker
const opts=()=>({root,origin,port:0,ffmpegPath:process.env.EDITUP_FFMPEG_PATH||'ffmpeg',ffprobePath:process.env.EDITUP_FFPROBE_PATH||'ffprobe'})
const manifest=()=>({version:1,timebase:90000,projectId:'test',revision:1,format:{fps:30,width:160,height:120,fit:'cover'},
  assets:[{id:'a',path:'video.mp4'}],cuts:[{id:'c',assetId:'a',inTick:0,outTick:90000}]})
function request(worker,route,{method='GET',body,headers={},auth=true,requestOrigin=origin,host}={}){
  const url=new URL(worker.endpoint+route)
  const data=body===undefined?undefined:JSON.stringify(body)
  const final={...(requestOrigin!==null?{Origin:requestOrigin}:{}),...(auth?{Authorization:'Bearer '+worker.token}:{}),
    ...(data!==undefined?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(data)}:{}),
    ...(host?{Host:host}:{}),...headers}
  return new Promise((resolve,reject)=>{
    const req=http.request(url,{method,headers:final,timeout:10000},res=>{
      const chunks=[];res.on('data',c=>chunks.push(c));res.on('error',reject);res.on('end',()=>{
        const raw=Buffer.concat(chunks)
        resolve({status:res.statusCode,headers:res.headers,raw,json:()=>JSON.parse(raw.toString())})
      })
    });req.on('timeout',()=>req.destroy(new Error('request timeout')));req.on('error',reject);req.end(data)
  })
}
async function poll(id,w=worker){
  for(let i=0;i<300;i++){
    const response=await request(w,'/v1/jobs/'+id)
    assert.equal(response.status,200)
    const s=response.json()
    if(s.status!=='running')return s
    await new Promise(resolve=>setTimeout(resolve,50))
  }
  throw new Error('job timeout')
}
before(async()=>{
  root=await mkdtemp(path.join(os.tmpdir(),'editup-worker-'))
  outside=await mkdtemp(path.join(os.tmpdir(),'editup-worker-outside-'))
  await run(opts().ffmpegPath,['-v','error','-n','-f','lavfi','-i','color=blue:size=160x120:rate=30:duration=3',
    '-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=3',
    '-c:v','libx264','-threads','1','-c:a','aac','-t','3',path.join(root,'video.mp4')])
  worker=await startLocalWorker(opts())
})
after(async()=>{await worker?.close();if(root)await rm(root,{recursive:true,force:true});if(outside)await rm(outside,{recursive:true,force:true})})

test('actual HTTP server binds loopback, rejects forged origins/Host/token, and strict CORS preflight',async()=>{
  assert.match(worker.endpoint,/^http:\/\/127\.0\.0\.1:\d+$/)
  assert.match(worker.token,/^[A-Za-z0-9_-]{43}$/)
  const route='/v1/jobs'
  for(const init of [{requestOrigin:'https://evil.invalid'},{requestOrigin:null},{host:'evil.invalid:4317'},{host:'localhost:'+new URL(worker.endpoint).port}]){
    const result=await request(worker,route,init)
    assert.equal(result.status,403);assert.equal(result.headers['access-control-allow-origin'],undefined)
  }
  assert.equal((await request(worker,route,{auth:false})).status,401)
  assert.equal((await request(worker,route,{headers:{Authorization:'Bearer incorrect'}})).status,401)
  const cors=await request(worker,route,{method:'OPTIONS',auth:false,headers:{'Access-Control-Request-Method':'POST',
    'Access-Control-Request-Headers':'authorization,content-type','Access-Control-Request-Private-Network':'true'}})
  assert.equal(cors.status,204)
  assert.equal(cors.headers['access-control-allow-origin'],origin)
  assert.equal(cors.headers['access-control-allow-private-network'],'true')
  assert.equal(cors.headers['access-control-allow-credentials'],undefined)
  assert.equal((await request(worker,route,{method:'OPTIONS',auth:false,headers:{'Access-Control-Request-Method':'DELETE'}})).status,403)
  const other=await startLocalWorker(opts())
  try{
    assert.notEqual(other.token,worker.token)
    assert.equal((await request(other,route,{headers:{Authorization:'Bearer '+worker.token}})).status,401)
  }finally{await other.close()}
  for(const invalid of ['*','null','https://example.com','http://localhost:3000/']){
    await assert.rejects(startLocalWorker({...opts(),origin:invalid}),/Origem|origem/)
  }
})

test('rejects manifest extras, path escapes, symlinks and auto-edit without paid opt-in',async()=>{
  const route='/v1/jobs'
  for(const p of ['../escape.mp4','/tmp/video.mp4','.editup-ai-first/jobs/old/video.mp4','https://evil.invalid/file.mp4']){
    const m=manifest();m.assets[0].path=p
    assert.equal((await request(worker,route,{method:'POST',body:m})).status,400)
  }
  const m=manifest();m.outputPath='somewhere.mp4'
  assert.equal((await request(worker,route,{method:'POST',body:m})).status,400)
  if(process.platform!=='win32'){
    await symlink(path.join(root,'video.mp4'),path.join(root,'link.mp4'))
    const bad=manifest();bad.assets[0].path='link.mp4'
    assert.equal((await request(worker,route,{method:'POST',body:bad})).status,400)
  }
  assert.equal((await request(worker,'/v1/auto-jobs',{method:'POST',body:{allowPaid:true,request:{}}})).status,403)
  const paidWorker=await startLocalWorker({...opts(),allowPaid:true})
  try{
    assert.equal((await request(paidWorker,'/v1/auto-jobs',{method:'POST',body:{allowPaid:false,request:{}}})).status,403)
    assert.equal((await request(paidWorker,'/v1/auto-jobs',{method:'POST',body:{allowPaid:true,request:{}}})).status,400)
  }finally{await paidWorker.close()}
})

test('real deterministic render exposes validated MP4 and timeline only for owned job, no absolute paths',async()=>{
  const launch=await request(worker,'/v1/jobs',{method:'POST',body:manifest()})
  assert.equal(launch.status,202)
  const id=launch.json().jobId
  assert.equal((await request(worker,'/v1/jobs/'+id+'/video')).status,409)
  const s=await poll(id)
  assert.equal(s.status,'succeeded');assert.equal(s.phase,'complete')
  assert.equal(s.result.durationFrames,30)
  assert(s.events.some(e=>e.phase==='render'))
  assert(!JSON.stringify(s).includes(root))
  const video=await request(worker,'/v1/jobs/'+id+'/video')
  assert.equal(video.status,200);assert.equal(video.headers['content-type'],'video/mp4')
  assert.equal(video.raw.length,s.result.bytes)
  assert.equal(createHash('sha256').update(video.raw).digest('hex'),s.result.sha256)
  const timeline=await request(worker,'/v1/jobs/'+id+'/timeline')
  assert.equal(timeline.status,200)
  assert.equal(timeline.json().projectId,'test')
  assert(!JSON.stringify(timeline.json()).includes(root))
  assert.equal((await request(worker,'/v1/jobs/'+id+'/video',{auth:false})).status,401)
  assert.equal((await request(worker,'/v1/jobs/'+id+'/manifest.json')).status,404)
  const other=await startLocalWorker(opts())
  try{assert.equal((await request(other,'/v1/jobs/'+id)).status,404)}finally{await other.close()}
  const jobDir=path.join(root,'.editup-ai-first','jobs',id)
  const result=JSON.parse(await readFile(path.join(jobDir,'result.json'),'utf8'))
  await appendFile(path.join(jobDir,result.video),Buffer.from('tamper'))
  assert.equal((await request(worker,'/v1/jobs/'+id+'/video')).status,409)
})

test('only one active job and cancellation never serves artifacts',async()=>{
  const m=manifest();m.format.width=1920;m.format.height=1080;m.cuts[0].outTick=270000
  const response=await request(worker,'/v1/jobs',{method:'POST',body:m})
  assert.equal(response.status,202)
  const id=response.json().jobId
  assert.equal((await request(worker,'/v1/jobs',{method:'POST',body:m})).status,409)
  const cancelled=await request(worker,'/v1/jobs/'+id+'/cancel',{method:'POST'})
  assert.equal(cancelled.status,202);assert.equal(cancelled.json().cancellationRequested,true)
  assert.equal((await poll(id)).status,'cancelled')
  assert.equal((await request(worker,'/v1/jobs/'+id+'/video')).status,409)
})


test('explicitly authorized AutoEdit enters actual pipeline but fails before remote call if local Whisper config is missing',async()=>{
  const autoWorker=await startLocalWorker({...opts(),allowPaid:true,whisperOptions:{
    pythonPath:path.join(root,'missing-python'),modelPath:path.join(root,'missing-model.pt')
  }})
  try{
    const m=manifest()
    const response=await request(autoWorker,'/v1/auto-jobs',{method:'POST',body:{allowPaid:true,request:{
      projectId:m.projectId,revision:m.revision,format:m.format,assets:m.assets,brief:'Selecione um trecho.',maxDurationTicks:90000,language:'pt'
    }}})
    assert.equal(response.status,202)
    const accepted=response.json()
    assert.equal(accepted.phase,'analyze-and-plan')
    const final=await poll(accepted.jobId,autoWorker)
    assert.equal(final.status,'failed')
    assert.equal((await request(autoWorker,'/v1/jobs/'+accepted.jobId+'/video')).status,409)
  }finally{await autoWorker.close()}
})
