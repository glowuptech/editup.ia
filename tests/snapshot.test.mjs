import test from 'node:test'
import assert from 'node:assert/strict'
import {createProject,applyOperation} from '../lib/timeline.mjs'
import {makeSnapshot,readSnapshot,relink} from '../lib/snapshot.mjs'

test('the initial sequence has no examples',()=>{
  const project = createProject()
  assert.deepEqual(project.clips,[])
  assert.equal(project.name,'Novo projeto')
  assert.equal(project.aspect,'16:9')
})

test('restore only matching originals and reject invalid timeline data',async()=>{
  const project = applyOperation(createProject(),{type:'add',clip:{
    id:'clip', name:'take', track:'video', sourceIn:30, length:30, start:0, assetId:'src'
  }})
  const file = new File(['source'],'take.mp4')
  const asset = {id:'src',kind:'video',duration:2,name:file.name,url:'blob:private',file}
  const input = {project,assets:[asset],installed:[],at:12,selected:'clip',chat:'private'}
  const version = await makeSnapshot(input,'Corte final')
  const text = JSON.stringify(version)
  assert.doesNotMatch(text,/private|"url"|"file"/)
  const read = readSnapshot(JSON.parse(text))
  assert.equal(read.project.name,'Corte final')
  assert.equal(read.at,12)
  assert.deepEqual(read.project.tracks,project.tracks)
  assert.deepEqual(read.project.clips,project.clips)
  assert.deepEqual((await relink(read,[new File(['change'],'take.mp4')])).missing,['take.mp4'])
  const renamed = new File(['source'],'renamed.mp4')
  assert.equal((await relink(read,[renamed])).session.assets[0].file,renamed)
  assert.throws(()=>readSnapshot({...read,schemaVersion:2}))
  assert.throws(()=>readSnapshot({...read,assets:[]}))
  read.project.clips[0].length = 31
  assert.throws(()=>readSnapshot(read))
})
