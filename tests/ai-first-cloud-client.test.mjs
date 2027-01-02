import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createCloudClient,buildCloudCandidates,validateCloudFiles,CLOUD_INPUT_LIMIT} from '../lib/ai-first/cloud-client.mjs'
import {projectTimeline} from '../lib/ai-first/timeline-bridge.mjs'

const token='fake-session-only-test'
const file=new File(['original'],'a.mp4',{type:'video/mp4'})
const manifest={version:1,timebase:90000,projectId:'cloud-test',revision:1,format:{width:320,height:240,fps:30,fit:'cover'},assets:[{id:'a',path:'a.mp4'}],
  cuts:[{id:'one',assetId:'a',inTick:0,outTick:90000}]}
const files=new Map([['a',file]])
const json=x=>Response.json(x)
function mock(handler){
  const requests=[]
  return {requests,client:createCloudClient({token,fetchImpl:async(url,options)=>{requests.push({url,...options});return handler(url,options)}})}
}
test('rejects mismatched files, reserved IDs, oversized uploads and absent token before network',()=>{
  assert.deepEqual(validateCloudFiles(manifest,files),manifest)
  assert.throws(()=>validateCloudFiles(manifest,new Map()),/original/)
  assert.throws(()=>validateCloudFiles(manifest,new Map([['a',new File(['a'],'wrong.mp4')]])),/Revincule/)
  const reserved={...manifest,assets:[{id:'manifest',path:'a.mp4'}],cuts:[{...manifest.cuts[0],assetId:'manifest'}]}
  assert.throws(()=>validateCloudFiles(reserved,new Map([['manifest',file]])),/reservado/)
  const big=new File([new Uint8Array(CLOUD_INPUT_LIMIT)],'a.mp4')
  assert.throws(()=>validateCloudFiles(manifest,new Map([['a',big]])),/limite/)
  assert.throws(()=>createCloudClient({token:''}),/conta/)
})
test('real word candidate contracts are bounded and frame aligned without timeline access',async()=>{
  const asset={id:'media-a',name:'a.mp4',file,kind:'video',hasAudio:true,duration:2}
  let calls=0
  const data=await buildCloudCandidates({assets:[asset],projectId:'cloud-test',format:{width:320,height:240,fps:30},signal:new AbortController().signal,
    async *decode(){yield {audio:new Blob(['wav'],{type:'audio/wav'}),duration:2,start:0}},
    async transcribe(){calls++;return {words:[{w:'Olá',s:0.13,e:0.4},{w:'mundo.',s:0.5,e:1.18}]}}})
  assert.equal(calls,1)
  assert.equal(data.manifest.cuts[0].inTick,9000)
  assert.equal(data.manifest.cuts[0].outTick,108000)
  assert.deepEqual(data.segments,[{id:'take-1',text:'Olá mundo.'}])
  assert.equal(data.files.get('asset-1'),file)
  await assert.rejects(buildCloudCandidates({assets:[{...asset,duration:361}],projectId:'x',format:manifest.format,transcribe(){throw Error('not called')}}),/8 trechos/)
})
test('director config and consent: exact provider, no redirects, authenticated fixed routes, selected cuts only',async()=>{
  const {client,requests}=mock((url,options)=>options.method==='GET'?json({provider:'anthropic',model:'server-model',requiresPaidConsent:true}):json({manifest,report:{provider:'anthropic',model:'server-model'}}))
  const config=await client.getPlanConfig()
  assert.equal(config.model,'server-model')
  const args={manifest,segments:[{id:'one',text:'fala'}],brief:'Cortar',provider:config.provider,maxDurationTicks:90000}
  await assert.rejects(client.plan({...args,allowPaid:false}),/Autorize/)
  assert.equal(requests.length,1)
  assert.deepEqual((await client.plan({...args,allowPaid:true})).manifest,manifest)
  assert.equal(JSON.parse(requests[1].body).provider,'anthropic')
  assert.equal(requests[1].url,'/api/ai-first/plan')
  for(const r of requests){assert.equal(r.headers.Authorization,'Bearer '+token);assert.equal(r.redirect,'error');assert.equal(r.mode,'same-origin')}
  const altered=mock(()=>json({manifest:{...manifest,cuts:[{...manifest.cuts[0],outTick:60000}]},report:{provider:'anthropic'}})).client
  await assert.rejects(altered.plan({...args,allowPaid:true}),/alterou dados/)
})
test('multipart cloud output verifies actual bytes and exact timeline before preview',async()=>{
  const hash=x=>createHash('sha256').update(x).digest('hex')
  const videoBytes='fake MP4 bytes for test'
  const timeline=projectTimeline(manifest,[{id:'a',durationSeconds:1,hasAudio:true,sha256:hash('original')}])
  const result={jobId:'cloud-result',durationFrames:30,sha256:hash(videoBytes),bytes:Buffer.byteLength(videoBytes),needsVisualReview:true}
  function payload(replace={}){
    const form=new FormData()
    form.set('video',new File([replace.video??videoBytes],'editup.mp4',{type:'video/mp4'}))
    form.set('timeline',JSON.stringify(replace.timeline??timeline))
    form.set('result',JSON.stringify(result))
    return new Response(form)
  }
  const {client,requests}=mock(()=>payload())
  const rendered=await client.render(manifest,files)
  assert.equal(await rendered.video.text(),videoBytes)
  assert.equal(requests[0].url,'/api/ai-first/render')
  assert.equal(requests[0].body.get('a').name,'a.mp4')
  await assert.rejects(mock(()=>payload({video:'tampered'})).client.render(manifest,files))
  const wrong=projectTimeline(manifest,[{id:'a',durationSeconds:1,hasAudio:true,sha256:'0'.repeat(64)}])
  await assert.rejects(mock(()=>payload({timeline:wrong})).client.render(manifest,files),/hash dos originais/)
  await assert.rejects(mock(()=>new Response('SECRET',{status:503})).client.render(manifest,files),e=>e.message.includes('503')&&!e.message.includes('SECRET'))
})
