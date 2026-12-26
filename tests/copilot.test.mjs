import test from 'node:test'
import assert from 'node:assert/strict'
import {POST} from '../app/api/copilot/route.js'
import {proposalFor} from '../lib/copilot.mjs'
import {applyOperation,createProject} from '../lib/timeline.mjs'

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

test('GPT verifies access and accepts only a structured action',async t=>{
  const env={
    NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',
    NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_anon_test',
    EDITUP_ADMIN_USER_IDS:'admin',
    OPENAI_API_KEY:'sk-test',
    EDITUP_SETTINGS_ENCRYPTION_KEY:''
  }
  const previous=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]))
  Object.assign(process.env,env)
  t.after(()=>{
    for (const [key,value] of Object.entries(previous)) {
      if (value===undefined) delete process.env[key]
      else process.env[key]=value
    }
  })
  let providerCalls=0
  let proposed={action:'square'}
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if (String(url).startsWith(env.NEXT_PUBLIC_SUPABASE_URL)) {
      assert.equal(new Headers(options.headers).get('apikey'),env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
      return Response.json({id:new Headers(options.headers).get('authorization').endsWith('admin')?'admin':'other'})
    }
    assert.equal(String(url),'https://api.openai.com/v1/responses')
    providerCalls++
    const body=JSON.parse(options.body)
    assert.equal(body.input,'Deixe em formato quadrado')
    assert.equal(body.store,false)
    assert.equal(body.text.format.strict,true)
    return Response.json({status:'completed',output:[{type:'message',content:[
      {type:'output_text',text:JSON.stringify(proposed)}
    ]}]})
  })
  const request=token=>new Request('https://editup.invalid/api/copilot',{
    method:'POST',headers:token?{Authorization:'Bearer '+token}:{},
    body:JSON.stringify({prompt:'Deixe em formato quadrado'})
  })
  assert.equal((await POST(request())).status,401)
  assert.equal((await POST(request('other'))).status,403)
  assert.equal(providerCalls,0)
  assert.deepEqual(await (await POST(request('admin'))).json(),{action:'square'})
  proposed={action:'exec'}
  assert.equal((await POST(request('admin'))).status,502)
})
