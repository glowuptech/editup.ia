import test from 'node:test'
import assert from 'node:assert/strict'
import {POST as settings} from '../app/api/browser-integrations/route.js'
import {credentialCookie} from '../lib/browser-integrations.mjs'
import {GET as anthropicStatus} from '../app/api/anthropic/status/route.js'
import {saveBrowserIntegration} from '../lib/browser-integrations-client.mjs'

const origin='https://editup.invalid'
function request(body,{cookie,site=origin}={}) {
  return new Request(origin+'/api/browser-integrations',{
    method:'POST',headers:{Origin:site,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)
  })
}

test('signed-out users connect Dropbox without Supabase and the OpenAI key is never accepted from the browser',async t=>{
  const previous=process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
  process.env.EDITUP_BROWSER_INTEGRATIONS_KEY='12'.repeat(32)
  t.after(()=>{
    if (previous===undefined) delete process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
    else process.env.EDITUP_BROWSER_INTEGRATIONS_KEY=previous
  })
  const root={'.tag':'folder',id:'id:root',name:'Studio',path_lower:'/studio'}
  const clip={'.tag':'file',id:'id:take',name:'Take.mp4',path_lower:'/studio/take.mp4',rev:'abc',size:4}
  const token='sl.dropbox-test'
  t.mock.method(globalThis,'fetch',async (input,options)=>{
    const url=new URL(input)
    assert.notEqual(url.hostname,'api.openai.com')
    assert.equal(new Headers(options.headers).get('authorization'),'Bearer '+token)
    if (url.pathname.endsWith('/get_current_account')) {
      return Response.json({account_id:'id:account',root_info:{home_namespace_id:'home'}})
    }
    if (url.pathname.endsWith('/get_metadata')) {
      return Response.json(JSON.parse(options.body).path==='id:take'?clip:root)
    }
    if (url.pathname.endsWith('/list_folder')) return Response.json({entries:[clip],has_more:false})
    assert.equal(url.hostname,'content.dropboxapi.com')
    return new Response('take',{headers:{'Dropbox-API-Result':JSON.stringify(clip)}})
  })
  assert.equal((await settings(request({action:'save',provider:'openai',token:'sk-project-test'}))).status,400)

  const saved=await settings(request({action:'save',provider:'dropbox',token,path:'/Studio'}))
  assert.equal(saved.status,200)
  const cookieHeader=saved.headers.get('set-cookie')
  assert.match(cookieHeader,/HttpOnly.*SameSite=None.*Secure.*Partitioned/)
  assert.ok(!cookieHeader.includes(token))
  assert.ok(!(await saved.text()).includes(token))
  const options={cookie:cookieHeader.split(';')[0]}
  assert.deepEqual(await (await settings(request({action:'status'},options))).json(),{ready:true,dropbox:true,anthropic:false})
  assert.equal((await settings(request({action:'status'},{...options,site:'https://elsewhere.invalid'}))).status,403)
  const list=await settings(request({action:'list'},options))
  assert.deepEqual((await list.json()).entries,[{id:'id:take',name:'Take.mp4',rev:'abc',size:4,tooLarge:false}])
  const download=await settings(request({action:'download',item:'id:take',rev:'abc'},options))
  assert.equal(await download.text(),'take')
  const reset=await settings(request({action:'reset',provider:'dropbox'},options))
  assert.match(reset.headers.get('set-cookie'),/^editup_browser_dropbox=;.*Max-Age=0/)
})

test('Claude key is validated, encrypted into an origin-bound HttpOnly cookie, and removable',async t=>{
  const previous=process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
  const previousAnthropic=process.env.ANTHROPIC_API_KEY
  process.env.EDITUP_BROWSER_INTEGRATIONS_KEY='34'.repeat(32)
  delete process.env.ANTHROPIC_API_KEY
  t.after(()=>{
    if(previous===undefined)delete process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
    else process.env.EDITUP_BROWSER_INTEGRATIONS_KEY=previous
    if(previousAnthropic===undefined)delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY=previousAnthropic
  })
  const token='sk-ant-'+ 'claude-test-key-'.repeat(3)
  t.mock.method(globalThis,'fetch',async (input,options)=>{
    assert.equal(new URL(input).href,'https://api.anthropic.com/v1/models?limit=1')
    assert.equal(new Headers(options.headers).get('x-api-key'),token)
    return Response.json({data:[{id:'claude-sonnet-test'}]})
  })
  const saved=await settings(request({action:'save',provider:'anthropic',token}))
  assert.equal(saved.status,200)
  const cookieHeader=saved.headers.get('set-cookie')
  assert.match(cookieHeader,/editup_browser_anthropic=.*HttpOnly.*SameSite=None.*Secure.*Partitioned/)
  assert.ok(!cookieHeader.includes(token))
  assert.ok(!(await saved.text()).includes(token))
  const options={cookie:cookieHeader.split(';')[0]}
  assert.deepEqual(await (await settings(request({action:'status'},options))).json(),{ready:true,dropbox:false,anthropic:true})
  const status=await anthropicStatus(new Request(origin+'/api/anthropic/status',{headers:{origin,...{cookie:options.cookie}}}))
  assert.deepEqual(await status.json(),{configured:true,browserSaved:true,checked:false,ready:false,message:'Chave configurada; teste a conexão.'})
  const reset=await settings(request({action:'reset',provider:'anthropic'},options))
  assert.match(reset.headers.get('set-cookie'),/^editup_browser_anthropic=;.*Max-Age=0/)
})

test('local HTTP credentials keep a same-site cookie',()=>{
  const key=Buffer.alloc(32,18)
  const cookie=credentialCookie(new Request('http://localhost:3000/api/browser-integrations'),'dropbox',
    {token:'sl.dropbox-test'},key)
  assert.match(cookie,/SameSite=Strict/)
  assert.doesNotMatch(cookie,/; Secure|; Partitioned/)
})

test('credential save confirms the Preview can read the browser cookie',async t=>{
  const requests=[]
  t.mock.method(globalThis,'fetch',async (_input,options)=>{
    requests.push({body:JSON.parse(options.body),credentials:options.credentials})
    return requests.length===1
      ? Response.json({connected:true,message:'Pasta verificada.'})
      : Response.json({ready:true,dropbox:true})
  })
  const saved=await saveBrowserIntegration({provider:'dropbox',token:'test-only-token',path:'/Studio'})
  assert.equal(saved.status.dropbox,true)
  assert.deepEqual(requests.map(item=>item.body.action),['save','status'])
  assert.ok(requests.every(item=>item.credentials==='include'))
})

test('credential save reports when the Preview cannot read the browser cookie',async t=>{
  let requestCount=0
  t.mock.method(globalThis,'fetch',async ()=>{
    requestCount++
    return requestCount===1
      ? Response.json({connected:true,message:'Pasta verificada.'})
      : Response.json({ready:true,dropbox:false})
  })
  await assert.rejects(
    saveBrowserIntegration({provider:'dropbox',token:'test-only-token',path:'/Studio'}),
    /não ficou disponível neste Preview/
  )
  assert.equal(requestCount,2)
})
