import assert from 'node:assert/strict'
import {resetLimits} from '../lib/openai/route.mjs'

export const ORIGIN = 'https://editup.invalid'
export const TEST_KEY = 'sk-test-' + 'a1B2c3D4'.repeat(4)

/** Define OPENAI_API_KEY (ou remove, com `key: null`) apenas durante o teste. */
export function useServerKey(t, key = TEST_KEY) {
  const previous = process.env.OPENAI_API_KEY
  if (key === null) delete process.env.OPENAI_API_KEY
  else process.env.OPENAI_API_KEY = key
  resetLimits()
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previous
    resetLimits()
  })
}

export function jsonRequest(path, body, {origin = ORIGIN, headers = {}} = {}) {
  return new Request(ORIGIN + path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', ...(origin ? {Origin: origin} : {}), ...headers},
    body: JSON.stringify(body),
  })
}

export const responsesReply = value => Response.json({
  status: 'completed',
  output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(value)}]}],
})

/** Confere que a chamada saiu para a OpenAI com a chave do servidor e devolve o corpo já lido. */
export function expectOpenAI(target, options, path) {
  assert.equal(String(target), 'https://api.openai.com/v1' + path)
  assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + TEST_KEY)
  return typeof options.body === 'string' ? JSON.parse(options.body) : options.body
}
