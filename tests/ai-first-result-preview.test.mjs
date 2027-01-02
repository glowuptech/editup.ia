import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {parseRenderResult,verifyRenderFile} from '../lib/ai-first/result-preview.mjs'
test('result preview verifies the selected local file rather than trusting its name',async()=>{
 const file=new File(['synthetic output'],'render.mp4',{type:'video/mp4'})
 const sha256=createHash('sha256').update('synthetic output').digest('hex')
 const result=parseRenderResult(JSON.stringify({jobId:'demo',sha256,bytes:file.size,durationFrames:30,needsVisualReview:false}))
 assert.equal(await verifyRenderFile(result,file),true)
 await assert.rejects(verifyRenderFile(result,new File(['synthetic outpuz'],'render.mp4')),/hash/)
 assert.throws(()=>parseRenderResult('{}'),/inválido/)
})
