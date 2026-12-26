import test from 'node:test'
import assert from 'node:assert/strict'
import {focusPosition} from '../lib/reframe.mjs'
import {applyOperation,createProject} from '../lib/timeline.mjs'
import {framingFilter,validateCutExport} from '../lib/export.mjs'

test('square reframing of vertical video moves the crop toward the focus without revealing borders',()=>{
  assert.deepEqual(focusPosition({x:0.5,y:0.35},720,1280,'1:1'),{cropX:50,cropY:16})
  assert.deepEqual(focusPosition({x:0.5,y:0.05},720,1280,'1:1'),{cropX:50,cropY:0})
  assert.deepEqual(focusPosition({x:0.94,y:0.5},1920,1080,'1:1'),{cropX:100,cropY:50})
})
test('reframing applies proportion and crop atomically while retaining other clips',()=>{
  const original=createProject()
  original.clips=[{id:'clip',track:'video',assetId:'source',start:0,length:30,sourceIn:0}]
  assert.match(framingFilter(original,original.clips[0],1080,1080),/pad=/)
  const next=applyOperation(original,{type:'reframe',id:'clip',value:'1:1',cropX:50,cropY:16})
  assert.equal(original.aspect,'16:9')
  assert.equal(next.aspect,'1:1')
  assert.equal(next.mediaFit,'cover')
  assert.equal(next.clips[0].props.cropY,16)
  assert.doesNotThrow(()=>validateCutExport(next))
  assert.match(framingFilter(next,next.clips[0],1080,1080),/crop=1080:1080:\(iw-ow\)\*0.5:\(ih-oh\)\*0.16/)
  assert.throws(()=>applyOperation(next,{type:'reframe',id:'clip',value:'1:1',cropX:50,cropY:101}))
})
