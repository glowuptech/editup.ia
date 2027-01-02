import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import {cloudRender,prepareCloudRender,CLOUD_RENDER_INPUT_BYTES} from '../lib/ai-first/cloud-render.mjs'

const run=promisify(execFile)
let dir,red,blue
const ffmpeg=process.env.EDITUP_FFMPEG_PATH||'ffmpeg'
const ffprobe=process.env.EDITUP_FFPROBE_PATH||'ffprobe'
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const manifest=()=>({version:1,timebase:90000,projectId:'cloud-test',revision:1,format:{fps:30,width:320,height:240,fit:'cover'},
  assets:[{id:'a',path:'red.mp4'},{id:'b',path:'blue.mp4'}],cuts:[{id:'second',assetId:'b',inTick:0,outTick:45000},{id:'first',assetId:'a',inTick:45000,outTick:90000}]})
const files=()=>new Map([['a',red],['b',blue]])
before(async()=>{
  dir=await mkdtemp(path.join(os.tmpdir(),'editup-cloud-test-'))
  async function generate(name,color,tone){
    const out=path.join(dir,name)
    const args=['-v','error','-n','-f','lavfi','-i',`color=${color}:size=320x240:rate=30:duration=2`]
    if(tone)args.push('-f','lavfi','-i',`sine=frequency=${tone}:sample_rate=48000:duration=2`,'-c:a','aac')
    args.push('-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-t','2',out)
    await run(ffmpeg,args,{timeout:15000})
    return new File([await readFile(out)],name,{type:'video/mp4'})
  }
  ;[red,blue]=await Promise.all([generate('red.mp4','red',440),generate('blue.mp4','blue',null)])
})
after(async()=>{if(dir)await rm(dir,{recursive:true,force:true})})

test('real server ingest hashes File bytes, probes actual audio and creates render DTO before manual timeline',async()=>{
  const m=manifest()
  const result=await prepareCloudRender({manifest:m,files:files(),ffprobePath:ffprobe})
  assert.deepEqual(result.project.clips.map(c=>[c.mediaId,c.kind,c.start,c.offset,c.duration]),[
    ['b','video',0,0,.5],['a','video',.5,.5,.5],['a','audio',.5,.5,.5],
  ])
  assert.equal(result.project.durationInFrames,30)
  assert.equal(result.observations[0].sha256,hash(Buffer.from(await red.arrayBuffer())))
  assert.equal(result.observations[0].hasAudio,true)
  assert.equal(result.observations[1].hasAudio,false)
  assert.equal(result.formData.get('a').name,'red.mp4')
  assert.equal(result.timeline,undefined)
})

test('rejects mismatched source bytes, client paths and URL/field injection, unknown and oversized files',async()=>{
  const bad=manifest();bad.assets[0].path='elsewhere/red.mp4'
  await assert.rejects(prepareCloudRender({manifest:bad,files:files()}),/nome original/)
  const url=manifest();url.assets[0].path='https://evil.example/red.mp4'
  await assert.rejects(prepareCloudRender({manifest:url,files:files()}),/caminho relativo/)
  await assert.rejects(prepareCloudRender({manifest:manifest(),files:new Map([...files(),['unknown',blue]])}),/exatamente/)
  const conflict=manifest();conflict.assets[0].id='manifest';conflict.cuts[1].assetId='manifest'
  await assert.rejects(prepareCloudRender({manifest:conflict,files:new Map([['manifest',red],['b',blue]])}),/origem inválido/)
  const huge=new File([new Uint8Array(CLOUD_RENDER_INPUT_BYTES+1)],'red.mp4')
  await assert.rejects(prepareCloudRender({manifest:manifest(),files:new Map([['a',huge],['b',blue]])}),e=>e.status===413)
  await assert.rejects(prepareCloudRender({manifest:manifest(),files:files(),sourceHashes:{a:'a'.repeat(64),b:'b'.repeat(64)}}),/diverge/)
  const malformed=new File(['not a video'],'red.mp4')
  await assert.rejects(prepareCloudRender({manifest:manifest(),files:new Map([['a',malformed],['b',blue]])}),e=>e.status===422)
  const cancel=new AbortController()
  cancel.abort()
  await assert.rejects(prepareCloudRender({manifest:manifest(),files:files(),signal:cancel.signal}),e=>e.name==='AbortError')
  const cut=manifest();cut.cuts[1].outTick=270000
  await assert.rejects(prepareCloudRender({manifest:cut,files:files()}),/excede a duração/)
})

test('missing server Chromium fails closed, no browser download',async()=>{
  const original=process.env.EDITUP_CHROMIUM_PATH
  try{
    process.env.EDITUP_CHROMIUM_PATH=path.join(dir,'missing-chromium')
    await assert.rejects(cloudRender({manifest:manifest(),files:files()}),e=>e.status===503&&/Chromium/.test(e.message))
  }finally{if(original===undefined)delete process.env.EDITUP_CHROMIUM_PATH;else process.env.EDITUP_CHROMIUM_PATH=original}
})

test('real Remotion render only when provisioned; verifies video order, linked audio and projected source hashes',{timeout:180000},async t=>{
  if(!process.env.EDITUP_CHROMIUM_PATH)return t.skip('Server Chromium not configured; real Remotion render not validated.')
  const r=await cloudRender({manifest:manifest(),files:files()})
  assert.equal(r.result.durationFrames,30)
  assert.equal(r.result.sha256,hash(r.video))
  assert.equal(r.timeline.clips[0].mediaId,'b')
  assert.equal(r.timeline.clips[1].linkId,r.timeline.clips[2].linkId)
  assert.equal(r.timeline.assets[0].sha256,hash(Buffer.from(await red.arrayBuffer())))
  const output=path.join(dir,'output.mp4')
  await writeFile(output,r.video)
  async function pixel(seconds){
    const {stdout}=await run(ffmpeg,['-v','error','-ss',String(seconds),'-i',output,'-frames:v','1','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-'],{encoding:'buffer'})
    return [...stdout]
  }
  const first=await pixel(.2),second=await pixel(.7)
  assert(first[2]>150&&first[0]<60)
  assert(second[0]>150&&second[2]<60)
  async function rms(seconds){
    const {stdout}=await run(ffmpeg,['-v','error','-ss',String(seconds),'-i',output,'-t','.15','-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-'],{encoding:'buffer'})
    let sum=0
    for(let i=0;i+1<stdout.length;i+=2)sum+=stdout.readInt16LE(i)**2
    return Math.sqrt(sum/(stdout.length/2))
  }
  assert(await rms(.2)<20)
  assert(await rms(.7)>100)
})
