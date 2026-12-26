import test from 'node:test'
import assert from 'node:assert/strict'
import {activeClips,applyOperation,createProject,trackOf} from '../lib/timeline.mjs'
import {makeSnapshot,readSnapshot} from '../lib/snapshot.mjs'
import {validateCutExport} from '../lib/export.mjs'

const asset={id:'take',kind:'video',name:'Take.mp4',duration:4,hasAudio:true,file:new Blob(['fixture'])}
const insert=(project=createProject())=>applyOperation(project,{type:'insertMedia',asset,track:'video'})

test('video insertion uses the same source twice and linked cuts stay in sync',()=>{
  const initial=createProject()
  const inserted=insert(initial)
  const [picture,sound]=inserted.clips
  assert.equal(initial.clips.length,0)
  assert.equal(picture.assetId,sound.assetId)
  assert.equal(picture.audioSeparated,true)
  assert.equal(picture.linkId,sound.linkId)
  assert.equal(trackOf(inserted,sound.track).type,'audio')
  const split=applyOperation(inserted,{type:'split',id:picture.id,at:30})
  const second=split.clips.filter(clip=>clip.start===30)
  assert.equal(second.length,2)
  assert.equal(second[0].linkId,second[1].linkId)
  assert.notEqual(second[0].linkId,picture.linkId)
  const moved=applyOperation(split,{type:'move',id:second[1].id,start:40})
  assert.equal(moved.clips.filter(clip=>clip.start===40).length,2)
  const unlinked=applyOperation(inserted,{type:'unlink',id:sound.id})
  assert.equal(applyOperation(unlinked,{type:'delete',id:sound.id}).clips[0].audioSeparated,true)
  assert.throws(()=>applyOperation(applyOperation(inserted,{type:'track',id:sound.track,key:'lock'}),{type:'delete',id:picture.id}),/bloqueada/)
  assert.equal(validateCutExport(inserted)[0].renderVolume,100)
  assert.equal(validateCutExport(applyOperation(inserted,{type:'track',id:sound.track,key:'mute'}))[0].renderVolume,0)
})

test('overlapping video layers get free sound lanes and survive a snapshot round trip',async()=>{
  const first=insert()
  const ready=applyOperation(first,{type:'addTrack',trackType:'video'})
  const upper=ready.tracks.find(track=>track.type==='video'&&track.id!=='video')
  const project=applyOperation(ready,{type:'insertMedia',asset,track:upper.id})
  assert.equal(activeClips(project,'video',0)[0].track,upper.id)
  assert.equal(activeClips(project,'audio',0).length,2)
  assert.equal(new Set(project.clips.map(clip=>clip.track)).size,4)
  const snapshot=await makeSnapshot({project,assets:[asset],at:0,selected:null,installed:[]},'Duas camadas')
  const restored=readSnapshot(JSON.parse(JSON.stringify(snapshot)))
  assert.deepEqual(restored.project.tracks,project.tracks)
  assert.equal(restored.assets[0].hasAudio,true)
  assert.throws(()=>validateCutExport(project),/sobreposições/)
})
