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
