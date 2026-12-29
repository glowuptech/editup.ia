import test from 'node:test'
import assert from 'node:assert/strict'
import {POST} from '../app/api/copilot/route.js'
import {proposalFor} from '../lib/copilot.mjs'
import {applyOperation,createProject} from '../lib/timeline.mjs'
import {expectOpenAI,jsonRequest,responsesReply,useServerKey} from './openai-helpers.mjs'

test('GPT proposals leave the timeline untouched until applied and preserve the original',()=>{
  const project=createProject(true)
  const clip=project.clips.find(item=>item.id==='demo1')
  const {op}=proposalFor('split',clip,30)
  const changed=applyOperation(project,op)
  assert.equal(project.clips.length,5)
  assert.equal(changed.clips.length,6)
  assert.equal(changed.clips.find(item=>item.id===clip.id).length,30)
  assert.equal(applyOperation(project,proposalFor('remove',clip,0).op).clips.length,4)
  assert.throws(()=>proposalFor('split',clip,0),/cursor/)
  assert.throws(()=>proposalFor('remove',null,30),/Selecione/)
  assert.equal(proposalFor('unsupported',clip,0),null)
})

test('the copilot uses the server key, accepts only same-site requests and a structured action',async t=>{
  useServerKey(t)
  let providerCalls=0
  let proposed={action:'square'}
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    providerCalls++
    const body=expectOpenAI(url,options,'/responses')
    assert.equal(body.input,'Deixe em formato quadrado')
    assert.equal(body.store,false)
    assert.equal(body.text.format.strict,true)
    return responsesReply(proposed)
  })
  const prompt={prompt:'Deixe em formato quadrado'}
  assert.equal((await POST(jsonRequest('/api/copilot',prompt,{origin:'https://elsewhere.invalid'}))).status,403)
  assert.equal((await POST(jsonRequest('/api/copilot',prompt,{origin:null}))).status,403)
  assert.equal((await POST(jsonRequest('/api/copilot',{prompt:''}))).status,400)
  assert.equal(providerCalls,0)
  assert.deepEqual(await (await POST(jsonRequest('/api/copilot',prompt))).json(),{action:'square'})
  assert.equal(providerCalls,1)
  proposed={action:'exec'}
  const rejected=await POST(jsonRequest('/api/copilot',prompt))
  assert.equal(rejected.status,502)
  assert.equal((await rejected.json()).code,'bad_output')
})

test('the copilot explains a missing or malformed OPENAI_API_KEY without calling the provider',async t=>{
  t.mock.method(globalThis,'fetch',async ()=>assert.fail('Sem chave válida a OpenAI não deve ser chamada'))
  const prompt={prompt:'Deixe em formato quadrado'}
  useServerKey(t,null)
  const missing=await POST(jsonRequest('/api/copilot',prompt))
  assert.equal(missing.status,503)
  assert.equal((await missing.json()).code,'key_missing')
  useServerKey(t,'sk-curta')
  const malformed=await POST(jsonRequest('/api/copilot',prompt))
  assert.equal(malformed.status,503)
  assert.equal((await malformed.json()).code,'key_malformed')
})
