import test from 'node:test'
import assert from 'node:assert/strict'
import {addSubtitles,exportSubtitles,parseSrt} from '../lib/subtitles.mjs'
import {createProject} from '../lib/timeline.mjs'

const srt='\uFEFF1\r\n00:00:01,500 --> 00:00:02,000\r\nOlá & bem-vinda\r\nSegunda linha\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,000\r\nAté logo'

test('subtitle import preserves multiline UTF-8 text and exports frame-aligned SRT and VTT',()=>{
  const cues=parseSrt(srt)
  assert.deepEqual(cues.map(({start,length})=>[start,length]),[[45,15],[60,30]])
  const original=createProject()
  const project=addSubtitles(original,cues)
  assert.equal(original.clips.length,0)
  assert.deepEqual(parseSrt(exportSubtitles(project,'srt')),cues)
  assert.match(exportSubtitles(project,'vtt'),/^WEBVTT\n\n00:00:01\.500 --> 00:00:02\.000\nOlá &amp; bem-vinda\nSegunda linha/)
})

test('subtitle import rejects invalid timecodes, overlaps and locked tracks without partial insertion',()=>{
  assert.throws(()=>parseSrt(srt.replace('00:00:01,500','00:60:01,500')),/Horário/)
  assert.throws(()=>parseSrt(srt.replace('00:00:01,500','00:00:02,000')),/duração/)
  const original=createProject()
  const overlap=parseSrt(srt.replace('00:00:02,000 --> 00:00:03,000','00:00:01,900 --> 00:00:03,000'))
  assert.throws(()=>addSubtitles(original,overlap),/intervalo/)
  assert.equal(original.clips.length,0)
  original.tracks.find(track=>track.id==='caption').lock=true
  assert.throws(()=>addSubtitles(original,parseSrt(srt)),/bloqueada/)
})
