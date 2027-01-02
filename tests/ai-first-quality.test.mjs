import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,rm} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {inspectBlackFrames} from '../lib/ai-first/media/quality.mjs'
test('actual FFmpeg blackdetect flags black frames, distinguishes colored frames',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'editup-black-'));t.after(()=>rm(root,{recursive:true,force:true}))
 const ffmpegPath=process.env.EDITUP_FFMPEG_PATH||'ffmpeg'
 for(const color of ['black','red']){
  const file=path.join(root,color+'.mp4')
  execFileSync(ffmpegPath,['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c='+color+':s=160x90:r=30:d=1','-c:v','libx264',file])
  const report=await inspectBlackFrames(file,{allowedRoot:root,ffmpegPath})
  assert.equal(Boolean(report.warning),color==='black')
 }
})
