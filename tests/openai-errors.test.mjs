import test from 'node:test'
import assert from 'node:assert/strict'
import {openAIFailure,redactSecrets} from '../lib/openai-errors.mjs'
import {resolveOpenAIKey,OpenAIAccessError,serverKey} from '../lib/openai-access.mjs'

const failing=(status,error,headers={})=>new Response(JSON.stringify({error}),{status,headers:{'content-type':'application/json',...headers}})
const quiet=async run=>{
  const original=console.error
  console.error=()=>{}
  try {return await run()} finally {console.error=original}
}

test('redactSecrets remove qualquer trecho de chave', () => {
  assert.equal(redactSecrets('chave sk-proj-abc123_XYZ inválida'),'chave sk-*** inválida')
  assert.equal(redactSecrets('Incorrect API key provided: sk-proj-****abcd.'),'Incorrect API key provided: sk-***.')
  assert.equal(redactSecrets(null),'')
})

test('401 vira chave inválida sem expor a chave', async () => {
  const failure=await quiet(()=>openAIFailure(failing(401,{message:'Incorrect API key sk-proj-secret123',code:'invalid_api_key'},{'x-request-id':'req_1'}),'teste'))
  assert.equal(failure.category,'invalid_key')
  assert.equal(failure.status,502)
  assert.equal(failure.body.requestId,'req_1')
  assert.equal(failure.body.providerStatus,401)
  assert.ok(!JSON.stringify(failure).includes('secret123'))
})

test('429 diferencia falta de crédito de limite de requisições', async () => {
  const credits=await quiet(()=>openAIFailure(failing(429,{code:'insufficient_quota',message:'quota'})))
  const rate=await quiet(()=>openAIFailure(failing(429,{code:'rate_limit_exceeded',message:'slow down'})))
  assert.equal(credits.category,'no_credits')
  assert.equal(rate.category,'rate_limit')
  assert.equal(credits.status,429)
  assert.equal(rate.status,429)
})

test('403, 404 e 5xx recebem categorias próprias', async () => {
  assert.equal((await quiet(()=>openAIFailure(failing(403,{message:'x'})))).category,'forbidden')
  assert.equal((await quiet(()=>openAIFailure(failing(404,{code:'model_not_found'})))).category,'model_unavailable')
  const outage=await quiet(()=>openAIFailure(failing(502,{message:'bad gateway'})))
  assert.equal(outage.category,'provider_outage')
  assert.equal(outage.status,503)
})

test('400 inclui a mensagem do provedor já sanitizada', async () => {
  const failure=await quiet(()=>openAIFailure(failing(400,{message:'Unsupported parameter for sk-proj-leak999'})))
  assert.equal(failure.category,'bad_request')
  assert.match(failure.body.error,/Unsupported parameter/)
  assert.ok(!failure.body.error.includes('leak999'))
})

test('corpo ilegível não derruba o classificador', async () => {
  const failure=await quiet(()=>openAIFailure(new Response('<html>oops</html>',{status:500})))
  assert.equal(failure.category,'provider_outage')
})

test('chave do servidor é aparada e usada para requisições do próprio site', async () => {
  const saved={key:process.env.OPENAI_API_KEY,mode:process.env.EDITUP_OPENAI_SERVER_ACCESS}
  try {
    process.env.OPENAI_API_KEY='  sk-proj-server\n'
    delete process.env.EDITUP_OPENAI_SERVER_ACCESS
    assert.equal(serverKey(),'sk-proj-server')
    const own=new Request('https://editup.test/api/copilot',{method:'POST',headers:{origin:'https://editup.test'}})
    assert.deepEqual(await resolveOpenAIKey(own),{key:'sk-proj-server',source:'server'})
    const foreign=new Request('https://editup.test/api/copilot',{method:'POST',headers:{origin:'https://evil.test'}})
    await assert.rejects(()=>resolveOpenAIKey(foreign),error=>error instanceof OpenAIAccessError && error.status===401)
    process.env.EDITUP_OPENAI_SERVER_ACCESS='admin'
    await assert.rejects(()=>resolveOpenAIKey(own),error=>error instanceof OpenAIAccessError && error.status===401)
  } finally {
    for (const [name,value] of [['OPENAI_API_KEY',saved.key],['EDITUP_OPENAI_SERVER_ACCESS',saved.mode]]) {
      if (value===undefined) delete process.env[name]; else process.env[name]=value
    }
  }
})
