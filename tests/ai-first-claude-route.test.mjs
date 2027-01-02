import test from 'node:test'
import assert from 'node:assert/strict'
import {POST} from '../app/api/autoedit/sequence/route.js'
import {credentialCookie} from '../lib/browser-integrations.mjs'
import {resetLimits} from '../lib/openai/route.mjs'
test('Claude route chooses server provider independently of the OpenAI key',async t=>{
 const keys=['OPENAI_API_KEY','ANTHROPIC_API_KEY','EDITUP_AUTOEDIT_SEQUENCE_PROVIDER']
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 t.after(()=>{for(const k of keys)old[k]===undefined?delete process.env[k]:process.env[k]=old[k];resetLimits()})
 delete process.env.OPENAI_API_KEY
 process.env.ANTHROPIC_API_KEY='sk-ant-'+'secret'.repeat(7)
 process.env.EDITUP_AUTOEDIT_SEQUENCE_PROVIDER='anthropic'
 let calls=0
 t.mock.method(globalThis,'fetch',async (url,options)=>{
   calls++;assert.equal(url,'https://api.anthropic.com/v1/messages')
   assert.ok(!options.body.includes('private-name.mp4'))
   return Response.json({stop_reason:'end_turn',usage:{input_tokens:100,output_tokens:20},content:[{type:'text',text:JSON.stringify({sequence:[{id:'take-1',reason:'Trecho útil',role:'body',transition:'cut',preservePause:true,exposure:0,temperature:0,coverOn:null}]})}]})
 })
 const input={model:'gpt-4.1-mini',brief:'Selecionar',style:'dinamico',allowOmissions:true,target:null,takes:[{id:'private-take',assetId:'private-id',kind:'video',name:'private-name.mp4',from:0,to:3,text:'Oi'}]}
 const r=await POST(new Request('https://editup.invalid/api/autoedit/sequence',{method:'POST',headers:{origin:'https://editup.invalid','content-type':'application/json'},body:JSON.stringify(input)}))
 assert.equal(r.status,200)
 const data=await r.json()
 assert.equal(data.provider,'anthropic')
 assert.equal(data.sequence[0].id,'private-take')
 assert.equal(calls,1)
})

test('Claude key saved in this browser enables AutoEdit without a server Anthropic key',async t=>{
 const keys=['OPENAI_API_KEY','ANTHROPIC_API_KEY','EDITUP_AUTOEDIT_SEQUENCE_PROVIDER','EDITUP_BROWSER_INTEGRATIONS_KEY']
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 process.env.EDITUP_BROWSER_INTEGRATIONS_KEY='56'.repeat(32)
 delete process.env.OPENAI_API_KEY
 delete process.env.ANTHROPIC_API_KEY
 delete process.env.EDITUP_AUTOEDIT_SEQUENCE_PROVIDER
 t.after(()=>{for(const k of keys)old[k]===undefined?delete process.env[k]:process.env[k]=old[k];resetLimits()})
 const key='sk-ant-'+ 'browser-test-key-'.repeat(3)
 const origin='https://editup.invalid'
 const cookie=credentialCookie(new Request(origin+'/api/browser-integrations'),'anthropic',key)
 let calls=0
 t.mock.method(globalThis,'fetch',async (url,options)=>{
   calls++;assert.equal(url,'https://api.anthropic.com/v1/messages')
   assert.equal(options.headers['x-api-key'],key)
   return Response.json({stop_reason:'end_turn',usage:{input_tokens:100,output_tokens:20},content:[{type:'text',text:JSON.stringify({sequence:[{id:'take-1',reason:'Trecho útil',role:'body',transition:'cut',preservePause:true,exposure:0,temperature:0,coverOn:null}]})}]})
 })
 const input={model:'gpt-4.1-mini',brief:'Selecionar',style:'dinamico',allowOmissions:true,target:null,takes:[{id:'private-take',assetId:'private-id',kind:'video',name:'private-name.mp4',from:0,to:3,text:'Oi'}]}
 const response=await POST(new Request(origin+'/api/autoedit/sequence',{method:'POST',headers:{origin,'content-type':'application/json',cookie},body:JSON.stringify(input)}))
 const data=await response.json()
 assert.equal(response.status,200,JSON.stringify(data))
 assert.equal(data.provider,'anthropic')
 assert.equal(calls,1)
})
