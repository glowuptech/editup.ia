import test from 'node:test'
import assert from 'node:assert/strict'
import {createSceneMap,insertSceneCut,moveSceneStart,readSceneMap,removeSceneCut} from '../lib/scene-map.mjs'

const source={name:'referencia.mp4',width:720,height:1280,durationFrames:1467}

test('scene map edits ordered cuts and retains notes when joining adjacent scenes',()=>{
  const original=createSceneMap(source,{start:1,end:4,cuts:[{seconds:2},{seconds:2.001},{seconds:3}]})
  assert.deepEqual(original.scenes.map(scene=>scene.startFrame),[30,60,90])
  const inserted=insertSceneCut(original,75)
  const moved=moveSceneStart(inserted,2,80)
  moved.scenes[1].sound='Whoosh'
  moved.scenes[2].sound='Impacto'
  const joined=removeSceneCut(moved,2)
  assert.deepEqual(joined.scenes.map(scene=>scene.startFrame),[30,60,90])
  assert.equal(joined.scenes[1].sound,'Whoosh\nImpacto')
  assert.deepEqual(readSceneMap(JSON.parse(JSON.stringify(joined))),joined)
})

test('invalid cuts, out-of-range scenes and unrecognized fields are rejected',()=>{
  const map=createSceneMap(source,{start:0,end:4,cuts:[{seconds:2}]})
  assert.throws(()=>insertSceneCut(map,60),/cena/)
  assert.throws(()=>moveSceneStart(map,1,120),/vizinhos/)
  assert.throws(()=>removeSceneCut(map,0),/interno/)
  assert.throws(()=>readSceneMap({...map,endFrame:50}),/limites/)
  assert.throws(()=>readSceneMap({...map,code:'eval()'}))
})
