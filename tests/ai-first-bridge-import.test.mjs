import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {projectTimeline} from '../lib/ai-first/timeline-bridge.mjs'
import {parseTimeline,prepareTimelineProject,hashSelectedFile} from '../lib/ai-first/bridge-import.mjs'

function fixture() {
  const files = new Map([
    ['asset-a',new File(['original bytes a'],'a.mp4',{type:'video/mp4'})],
    ['asset-b',new File(['original bytes b'],'renamed.mov',{type:'video/quicktime'})],
  ])
  const manifest = {version:1,timebase:90_000,projectId:'video-test',revision:4,format:{fps:25,width:1440,height:1080,fit:'cover'},
    assets:[{id:'asset-a',path:'media/a.mp4'},{id:'asset-b',path:'media/b.mov'}],
    cuts:[{id:'cut-a',assetId:'asset-a',inTick:90_000,outTick:180_000},{id:'cut-b',assetId:'asset-b',inTick:0,outTick:90_000}]}
  const observations = [{id:'asset-a',durationSeconds:2,hasAudio:true,sha256:createHash('sha256').update('original bytes a').digest('hex')},
    {id:'asset-b',durationSeconds:1,hasAudio:false,sha256:createHash('sha256').update('original bytes b').digest('hex')}]
  const timeline = projectTimeline(manifest,observations)
  const probe = async file=>({duration:file.name==='a.mp4'?2:1,hasAudio:file.name==='a.mp4'})
  return {timeline,files,probe}
}
test('validated projection relinks original bytes and preserves format, order, A/V links and source IDs',async()=>{
  const {timeline,files,probe}=fixture()
  const parsed=parseTimeline(JSON.stringify(timeline))
  assert.deepEqual(parsed,timeline)
  const row=await prepareTimelineProject(parsed,files,{probe})
  assert.equal(row.aspect,'custom')
  assert.equal(row.fps,25)
  assert.deepEqual(row.custom,{w:1440,h:1080})
  assert.deepEqual(row.sourceRevision,{projectId:'video-test',revision:4})
  assert.equal(row.clips.length,3)
  assert.equal(row.clips[0].offset,1)
  assert.equal(row.clips[0].linkId,row.clips[1].linkId)
  assert.equal(row.clips[2].start,1)
  assert.equal(row.clips[2].name,'renamed.mov')
  assert.equal(row.media[0].file,files.get('asset-a'))
  assert.equal(row.media[1].hasAudio,false)
  assert.ok(row.media.every(m=>!Object.hasOwn(m,'url')))
})
test('rejects altered clips, timings, tracks, code, URLs, extra fields, invalid asset metadata and overrun',()=>{
  const {timeline}=fixture()
  const changes=[
    t=>t.clips[0].code='throw new Error("bad")',t=>t.clips[0].thumb='https://example.invalid/a.png',
    t=>t.clips[0].props.speed=2,t=>t.clips[1].linkId='broken',t=>t.clips[1].start=0.2,
    t=>t.clips[0].offset=10,t=>t.clips[0].offset=0.01,t=>t.tracks[0].hidden=true,
    t=>t.assets[0].path='../private.mp4',t=>t.assets[0].sha256='bad',t=>delete t.assets[0].sha256,
    t=>t.assets[0].duration=0,t=>t.durationTicks+=1,t=>t.markers.push({}),t=>t.requiresMediaRelink=false,
    t=>t.clips.reverse(),t=>t.assets[0].url='file:///tmp/secret',t=>t.projectId='../../secret',
  ]
  for(const change of changes){
    const altered=structuredClone(timeline);change(altered)
    assert.throws(()=>parseTimeline(JSON.stringify(altered)))
  }
  assert.throws(()=>parseTimeline('not JSON'))
  assert.throws(()=>parseTimeline(' '.repeat(2_000_001)))
})
test('wrong, missing or unplayable originals never create a review payload',async()=>{
  const {timeline,files,probe}=fixture()
  await assert.rejects(prepareTimelineProject(timeline,new Map(),{probe}),/Selecione um original/)
  const swapped=new Map([['asset-b',files.get('asset-a')],['asset-a',files.get('asset-b')]])
  await assert.rejects(prepareTimelineProject(timeline,swapped,{probe}),/SHA-256/)
  await assert.rejects(prepareTimelineProject(timeline,files,{probe:async()=>({duration:10,hasAudio:true})}),/Duração incompatível/)
  await assert.rejects(prepareTimelineProject(timeline,files,{probe:async()=>({duration:2,hasAudio:false})}),/Faixa de áudio incompatível/)
  await assert.rejects(prepareTimelineProject(timeline,files,{probe:async()=>{throw Error('codec indisponível')}}),/codec indisponível/)
  const controller=new AbortController(); controller.abort()
  await assert.rejects(prepareTimelineProject(timeline,files,{probe,signal:controller.signal}),{name:'AbortError'})
})
test('streamed file hashing matches Node SHA-256 across multiple chunks',async()=>{
  const buffer=Buffer.alloc(9*1024*1024,12)
  const file=new File([buffer],'large.mp4')
  assert.equal(await hashSelectedFile(file),createHash('sha256').update(buffer).digest('hex'))
})
