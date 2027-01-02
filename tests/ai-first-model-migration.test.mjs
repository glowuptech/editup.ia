import test from 'node:test'
import assert from 'node:assert/strict'
import {createResponse,textModel} from '../lib/openai/responses.mjs'
import {DEFAULT_MODEL} from '../lib/agent/tools.mjs'
import {TEST_KEY,responsesReply,expectOpenAI} from './openai-helpers.mjs'
test('legacy OpenAI defaults migrate to Luna while explicit overrides remain possible',async t=>{
 assert.equal(DEFAULT_MODEL,'gpt-6-luna')
 assert.equal(textModel({}),'gpt-6-luna')
 assert.equal(textModel({EDITUP_OPENAI_MODEL:'gpt-6.2-sol'}),'gpt-6.2-sol')
 const values=[]
 t.mock.method(globalThis,'fetch',async(target,options)=>{
  const body=expectOpenAI(target,options,'/responses')
  values.push([body.model,body.reasoning?.effort])
  return responsesReply({ok:true})
 })
 for(const model of ['gpt-6-luna','gpt-6.2-sol','gpt-4.1-mini'])await createResponse({key:TEST_KEY,model,input:'teste',maxOutputTokens:100})
 assert.deepEqual(values,[['gpt-6-luna','none'],['gpt-6.2-sol','low'],['gpt-4.1-mini',undefined]])
})
