import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {access,mkdtemp,mkdir,readFile,rm,symlink,writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {validateManifest,TIMEBASE,durationTicks} from '../lib/ai-first/manifest.mjs'
import {projectTimeline,reviseCuts} from '../lib/ai-first/timeline-bridge.mjs'
import {resolveAsset,workspaceRoot,hashFile} from '../lib/ai-first/workspace.mjs'
import {runEditJob} from '../lib/ai-first/job.mjs'

function manifest(){return {version:1,timebase:TIMEBASE,projectId:'sample',revision:1,
  format:{fps:30,width:160,height:90,fit:'cover'},assets:[{id:'media',path:'source.mp4'}],
  cuts:[{id:'one',assetId:'media',inTick:0,outTick:45000},{id:'two',assetId:'media',inTick:90000,outTick:135000}]}}
test('manifest rejects invalid tick alignment, arbitrary keys, path escape and duplicate IDs',()=>{
  const m=manifest()
  assert.equal(durationTicks(m),90000)
  for(const value of ['../x.mp4','C:/x.mp4','\\\\server\\x.mp4','dir/NUL.mp4','dir/x.']){
    const invalid=manifest();invalid.assets[0].path=value;assert.throws(()=>validateManifest(invalid))
  }
  for(const patch of [{outTick:45001},{id:'two'},{assetId:'bad'},{command:'rm'}]){
    const invalid=manifest();Object.assign(invalid.cuts[0],patch);assert.throws(()=>validateManifest(invalid))
  }
})
test('bridge preserves A/V links and gapless frame boundaries; revisions are immutable',()=>{
  const m=manifest(), t=projectTimeline(m,[{id:'media',hasAudio:true,durationSeconds:2}])
  assert.equal(t.clips.length,4)
  assert.equal(t.clips[0].linkId,t.clips[1].linkId)
  assert.equal(t.clips[2].start,t.clips[0].duration)
  assert.equal(t.clips[2].offset,1)
  assert.equal(projectTimeline(m,[{id:'media',hasAudio:false,durationSeconds:2}]).clips.length,2)
  const next=reviseCuts(m,{expectedRevision:1,cuts:[m.cuts[1]]})
  assert.equal(next.revision,2);assert.equal(m.cuts.length,2)
  assert.throws(()=>reviseCuts(m,{expectedRevision:2,cuts:m.cuts}),/Conflito/)
})
test('workspace rejects symbolic links outside the trusted root',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'editup-path-'));t.after(()=>rm(root,{recursive:true,force:true}))
  await writeFile(path.join(root,'safe.mp4'),'data')
  assert.equal(await resolveAsset(await workspaceRoot(root),'safe.mp4'),path.join(await workspaceRoot(root),'safe.mp4'))
  try{await symlink(path.join(root,'safe.mp4'),path.join(root,'alias.mp4'))}catch(e){if(e.code==='EPERM'){t.skip('symlink not available');return}throw e}
  await assert.rejects(resolveAsset(await workspaceRoot(root),'alias.mp4'),/Links/)
})
test('real end-to-end: media -> verified MP4 -> receipt -> timeline; no paid API',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'editup-job-')); t.after(()=>rm(root,{recursive:true,force:true}))
  const source=path.join(root,'source.mp4')
  const ffmpeg=process.env.EDITUP_FFMPEG_PATH||'ffmpeg'
  execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=160x90:rate=30:duration=2','-f','lavfi','-i','sine=frequency=440:duration=2','-c:v','libx264','-c:a','aac','-shortest',source])
  const hash=await hashFile(source)
  const job=await runEditJob({root,manifest:manifest(),jobId:'good',ffmpegPath:ffmpeg,ffprobePath:process.env.EDITUP_FFPROBE_PATH})
  const state=JSON.parse(await readFile(path.join(job.jobDirectory,'state.json'),'utf8'))
  assert.equal(state.status,'succeeded');assert.equal(job.durationFrames,30);assert.equal(job.sha256,await hashFile(job.outputPath))
  assert.equal(await hashFile(source),hash);assert.deepEqual(state.events.map(e=>e.phase),['ingest','render','validate','bridge','complete'])
  assert.equal(JSON.parse(await readFile(path.join(job.jobDirectory,'timeline.json'),'utf8')).clips.length,4)
  assert.equal(JSON.parse(await readFile(path.join(job.jobDirectory,'qa.json'),'utf8')).ok,true)
  await assert.rejects(runEditJob({root,manifest:manifest(),jobId:'good',ffmpegPath:ffmpeg}),/EEXIST/)
  const bad=manifest();bad.cuts[0].outTick=900000
  await assert.rejects(runEditJob({root,manifest:bad,jobId:'bad',ffmpegPath:ffmpeg}),/excede mídia/)
  const failed=path.join(root,'.editup-ai-first','jobs','bad')
  assert.equal(JSON.parse(await readFile(path.join(failed,'state.json'),'utf8')).status,'failed')
  await assert.rejects(access(path.join(failed,'timeline.json')))
})
test('changed source after transcript fails before publishing video',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'editup-changed-'));t.after(()=>rm(root,{recursive:true,force:true}))
  const source=path.join(root,'source.mp4')
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=160x90:rate=30:duration=2','-c:v','libx264',source])
  await assert.rejects(runEditJob({root,manifest:manifest(),jobId:'changed',sourceHashes:{media:'0'.repeat(64)}}),/alterada após transcrição/)
  const dir=path.join(root,'.editup-ai-first','jobs','changed')
  assert.equal(JSON.parse(await readFile(path.join(dir,'state.json'),'utf8')).status,'failed')
  await assert.rejects(access(path.join(dir,'result.json')))
})
