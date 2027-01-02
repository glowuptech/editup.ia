import test from 'node:test'
import assert from 'node:assert/strict'
import {runAutonomousEdit} from '../lib/ai-first/pipeline.mjs'
test('pipeline passes the actual prepared plan to render and preserves director telemetry',async()=>{
 const events=[],router={snapshot:()=>({calls:1})},manifest={id:'validated-manifest'}
 const dependencies={router,prepare:async()=>{events.push('prepare');return {segments:[1]}},
  plan:async x=>{events.push('plan');assert.deepEqual(x.segments,[1]);return {manifest,report:{model:'test'}}},
  render:async x=>{events.push('render');assert.equal(x.manifest,manifest);assert.equal(x.planning.telemetry.calls,1);return {jobId:'test'}}}
 assert.deepEqual(await runAutonomousEdit({root:'.',request:{},allowPaid:true,dependencies}),{jobId:'test'})
 assert.deepEqual(events,['prepare','plan','render'])
})
test('paid permission and planning failures prevent subsequent execution',async()=>{
 let called=false
 const dependencies={router:{snapshot:()=>({})},prepare:async()=>({}),plan:async()=>{throw Error('unavailable')},render:async()=>{called=true}}
 await assert.rejects(runAutonomousEdit({root:'.',request:{},dependencies}),/Autorize/)
 await assert.rejects(runAutonomousEdit({root:'.',request:{},allowPaid:true,dependencies}),/unavailable/)
 assert.equal(called,false)
})
test('synthetic media runs real director validation, render and timeline projection',async t=>{
 const {mkdtemp,rm,readFile}=await import('node:fs/promises')
 const {tmpdir}=await import('node:os')
 const path=(await import('node:path')).default
 const {execFileSync}=await import('node:child_process')
 const {hashFile}=await import('../lib/ai-first/workspace.mjs')
 const root=await mkdtemp(path.join(tmpdir(),'editup-integrated-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 const source=path.join(root,'input.mp4')
 execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=160x90:rate=30:duration=2','-f','lavfi','-i','sine=frequency=440:duration=2','-c:v','libx264','-c:a','aac','-shortest',source])
 const manifest={version:1,timebase:90000,projectId:'integration',revision:1,format:{fps:30,width:160,height:90,fit:'cover'},assets:[{id:'source',path:'input.mp4'}],cuts:[{id:'first',assetId:'source',inTick:0,outTick:45000},{id:'second',assetId:'source',inTick:90000,outTick:135000}]}
 const router={run:async()=>({value:{cutIds:['second']},provider:'mock',model:'mock'}),snapshot:()=>({calls:1})}
 const prepare=async()=>({brief:'Selecione o segundo trecho',manifest,segments:[{id:'first',text:'primeiro'},{id:'second',text:'segundo'}],maxDurationTicks:90000,sourceHashes:{source:await hashFile(source)}})
 const result=await runAutonomousEdit({root,request:{},jobId:'integration',allowPaid:true,dependencies:{prepare,router}})
 assert.equal(result.durationFrames,15)
 const timeline=JSON.parse(await readFile(path.join(result.jobDirectory,'timeline.json'),'utf8'))
 assert.equal(timeline.clips[0].offset,1)
 const report=JSON.parse(await readFile(path.join(result.jobDirectory,'director.json'),'utf8'))
 assert.deepEqual(report.selectedCutIds,['second'])
})
