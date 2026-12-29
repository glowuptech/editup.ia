import test from 'node:test'
import assert from 'node:assert/strict'
import {POST} from '../app/api/motion-adapt/route.js'
import {expectOpenAI,jsonRequest,responsesReply,useServerKey} from './openai-helpers.mjs'

test('motion adaptation is same-site only and returns only reviewed text',async t=>{
  useServerKey(t)
  let providerCalls=0
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    providerCalls++
    const body=expectOpenAI(url,options,'/responses')
    assert.equal(body.store,false)
    assert.equal(body.text.format.strict,true)
    assert.match(body.instructions,/não confiáveis/)
    assert.match(body.input,/Entrevista/)
    return responsesReply({text:'Entrevista em foco',reason:'Adaptei o título ao contexto.'})
  })
  const payload={sourceCode:'const x=1',prompt:'Use o tema',currentText:'Título',context:'Entrevista'}
  assert.equal((await POST(jsonRequest('/api/motion-adapt',payload,{origin:'https://elsewhere.invalid'}))).status,403)
  assert.equal(providerCalls,0)
  assert.deepEqual(await (await POST(jsonRequest('/api/motion-adapt',payload))).json(),
    {text:'Entrevista em foco',reason:'Adaptei o título ao contexto.'})
  assert.equal(providerCalls,1)
})
