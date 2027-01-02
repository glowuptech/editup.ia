import test from 'node:test'
import assert from 'node:assert/strict'
import {POST as plan,GET as info} from '../app/api/ai-first/plan/route.js'
import {POST as render} from '../app/api/ai-first/render/route.js'
test('cloud AI endpoints deny anonymous calls even with matching origin',async()=>{
 for(const [handler,url,method] of [[plan,'plan','POST'],[info,'plan','GET'],[render,'render','POST']]){
   const response=await handler(new Request('https://editup.invalid/api/ai-first/'+url,{method,headers:{origin:'https://editup.invalid'}}))
   assert.equal(response.status,401)
 }
})
