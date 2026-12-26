import test from 'node:test'
import assert from 'node:assert/strict'
import {POST} from '../app/api/motion-adapt/route.js'

test('motion adaptation authenticates and returns only reviewed text',async t=>{
  const env={NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_anon_test',
    EDITUP_ADMIN_USER_IDS:'admin',OPENAI_API_KEY:'sk-test',EDITUP_SETTINGS_ENCRYPTION_KEY:''}
  const previous=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]))
  Object.assign(process.env,env)
  t.after(()=>{for(const [key,value] of Object.entries(previous)){
    if(value===undefined)delete process.env[key];else process.env[key]=value
  }})
  let providerCalls=0
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(String(url).startsWith(env.NEXT_PUBLIC_SUPABASE_URL))return Response.json({id:new Headers(options.headers).get('authorization').endsWith('admin')?'admin':'other'})
    assert.equal(String(url),'https://api.openai.com/v1/responses')
    const body=JSON.parse(options.body);providerCalls++
    assert.equal(body.store,false)
    assert.equal(body.text.format.strict,true)
    assert.match(body.instructions,/não confiáveis/)
    assert.match(body.input,/Entrevista/)
    return Response.json({status:'completed',output:[{type:'message',content:[
      {type:'output_text',text:JSON.stringify({text:'Entrevista em foco',reason:'Adaptei o título ao contexto.'})}
    ]}]})
  })
  const request=token=>new Request('https://editup.invalid/api/motion-adapt',{method:'POST',
    headers:token?{Authorization:'Bearer '+token}:{},body:JSON.stringify({sourceCode:'const x=1',prompt:'Use o tema',currentText:'Título',context:'Entrevista'})})
  assert.equal((await POST(request())).status,401)
  assert.equal(providerCalls,0)
  assert.deepEqual(await (await POST(request('admin'))).json(),{text:'Entrevista em foco',reason:'Adaptei o título ao contexto.'})
  assert.equal(providerCalls,1)
})
