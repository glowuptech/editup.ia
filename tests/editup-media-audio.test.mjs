import test from 'node:test'
import assert from 'node:assert/strict'
import {linearVolume,videoOutputMuted} from '../lib/editup/media-audio.mjs'

const picture={id:'video-1',kind:'video',linkId:'pair-1'}
const sound={id:'audio-1',kind:'audio',linkId:'pair-1'}

test('unlinked video keeps its embedded audio audible unless globally muted',()=>{
  assert.equal(videoOutputMuted({...picture,linkId:undefined},[],false),false)
  assert.equal(videoOutputMuted({...picture,linkId:undefined},[],true),true)
})

test('linked video is muted only while its paired audio clip exists',()=>{
  assert.equal(videoOutputMuted(picture,[picture,sound]),true)
  assert.equal(videoOutputMuted(picture,[picture]),false)
})

test('audio dB volume converts to a bounded linear media volume',()=>{
  assert.equal(linearVolume(0),1)
  assert.equal(linearVolume(-20),0.1)
  assert.equal(linearVolume(12),1)
  assert.ok(linearVolume(-100)<0.0001)
})
