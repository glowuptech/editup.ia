import test from 'node:test'
import assert from 'node:assert/strict'
import {parseCommand,requiresSpeechAnalysis} from '../lib/assistant.mjs'

test('requests to remove recording mistakes are explained without editing any clips',()=>{
  const prompt='Remova os erros de gravação'
  assert.equal(requiresSpeechAnalysis(prompt),true)
  const result=parseCommand(prompt,'video-1',30)
  assert.equal(result.op,undefined)
  assert.match(result.message,/detecção automática/)
  assert.match(parseCommand('oi',null,0).message,/GPT · OpenAI/)
  assert.equal(parseCommand('Dividir aqui','video-1',30).op.type,'split')
})
