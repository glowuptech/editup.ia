import test from 'node:test'
import assert from 'node:assert/strict'
import {GET,POST} from '../app/api/anthropic/status/route.js'
import {credentialCookie} from '../lib/browser-integrations.mjs'

const origin='https://editup.invalid'
const apiKey='sk-ant-'+ 'x'.repeat(28)

function request(path,{method='GET',body,cookie,site=origin,ip='198.51.100.41'}={}) {
  const headers={Origin:site,'X-Forwarded-For':ip}
  if (body) headers['Content-Type']='application/json'
  if (cookie) headers.Cookie=cookie
  return new Request(origin+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})})
}

function configuredEnvironment(t,{serverKey}={}) {
  const previousBrowserKey=process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
  const previousAnthropicKey=process.env.ANTHROPIC_API_KEY
  process.env.EDITUP_BROWSER_INTEGRATIONS_KEY='12'.repeat(32)
  if (serverKey) process.env.ANTHROPIC_API_KEY=serverKey
  else delete process.env.ANTHROPIC_API_KEY
  t.after(()=>{
    if (previousBrowserKey===undefined) delete process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
    else process.env.EDITUP_BROWSER_INTEGRATIONS_KEY=previousBrowserKey
    if (previousAnthropicKey===undefined) delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY=previousAnthropicKey
  })
}

test('saves the personal Anthropic key in an encrypted HttpOnly cookie and never returns it',async t=>{
  configuredEnvironment(t)
  let providerCalls=0
  t.mock.method(globalThis,'fetch',async (input,options)=>{
    providerCalls++
    assert.equal(String(input),'https://api.anthropic.com/v1/models?limit=1')
    assert.equal(new Headers(options.headers).get('x-api-key'),apiKey)
    assert.equal(new Headers(options.headers).get('anthropic-version'),'2023-06-01')
    return Response.json({data:[{id:'claude-test'}]})
  })

  const saved=await POST(request('/api/anthropic/status',{method:'POST',body:{action:'save',key:apiKey}}))
  assert.equal(saved.status,200)
  const payload=await saved.json()
  assert.equal(payload.source,'panel')
  assert.equal(payload.ready,true)
  assert.ok(!JSON.stringify(payload).includes(apiKey))
  const setCookie=saved.headers.get('set-cookie')
  assert.match(setCookie,/HttpOnly.*SameSite=None.*Secure.*Partitioned/)
  assert.ok(!setCookie.includes(apiKey))
  const cookie=setCookie.split(';',1)[0]

  const status=await GET(request('/api/anthropic/status',{cookie}))
  const statusPayload=await status.json()
  assert.equal(statusPayload.configured,true)
  assert.equal(statusPayload.source,'panel')
  assert.ok(!JSON.stringify(statusPayload).includes(apiKey))

  const probe=await GET(request('/api/anthropic/status?probe=1',{cookie}))
  assert.equal((await probe.json()).ready,true)
  assert.equal(providerCalls,2)
})

test('rejects malformed keys and cross-origin writes before calling Anthropic',async t=>{
  configuredEnvironment(t)
  t.mock.method(globalThis,'fetch',async()=>assert.fail('Uma chave inválida não deve chamar a Anthropic'))
  const invalid=await POST(request('/api/anthropic/status',{method:'POST',body:{action:'save',key:'sk-ant-short'}}))
  assert.equal(invalid.status,400)
  const crossOrigin=await POST(request('/api/anthropic/status',{method:'POST',body:{action:'save',key:apiKey},site:'https://attacker.invalid'}))
  assert.equal(crossOrigin.status,403)
})

test('removes the personal key and falls back to the server key when configured',async t=>{
  const serverKey='sk-ant-'+'s'.repeat(28)
  configuredEnvironment(t,{serverKey})
  const encryptionKey=Buffer.from(process.env.EDITUP_BROWSER_INTEGRATIONS_KEY,'hex')
  const cookie=credentialCookie(request('/api/anthropic/status'),'anthropic',{key:apiKey},encryptionKey).split(';',1)[0]
  const removed=await POST(request('/api/anthropic/status',{method:'POST',body:{action:'reset'},cookie}))
  assert.equal(removed.status,200)
  assert.match(removed.headers.get('set-cookie'),/^editup_browser_anthropic=;.*Max-Age=0/)
  const status=await GET(request('/api/anthropic/status'))
  const payload=await status.json()
  assert.equal(payload.source,'server')
  assert.equal(payload.configured,true)
})
