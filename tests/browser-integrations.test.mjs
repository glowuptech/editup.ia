import test from 'node:test'
import assert from 'node:assert/strict'
import {POST as settings} from '../app/api/browser-integrations/route.js'
import {POST as copilot} from '../app/api/copilot/route.js'
import {credentialCookie} from '../lib/browser-integrations.mjs'
import {saveBrowserIntegration} from '../lib/browser-integrations-client.mjs'

const origin='https://editup.invalid'
function request(body,{cookie,site=origin}={}) {
  return new Request(origin+'/api/browser-integrations',{
    method:'POST',headers:{Origin:site,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)
  })
}

test('signed-out users verify their own keys and use GPT and Dropbox without Supabase',async t=>{
  const previous=process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
  process.env.EDITUP_BROWSER_INTEGRATIONS_KEY='12'.repeat(32)
  t.after(()=>{
    if (previous===undefined) delete process.env.EDITUP_BROWSER_INTEGRATIONS_KEY
    else process.env.EDITUP_BROWSER_INTEGRATIONS_KEY=previous
  })
  const root={'.tag':'folder',id:'id:root',name:'Studio',path_lower:'/studio'}
  const clip={'.tag':'file',id:'id:take',name:'Take.mp4',path_lower:'/studio/take.mp4',rev:'abc',size:4}
  const key='sk-project-test'
  const token='sl.dropbox-test'
  t.mock.method(globalThis,'fetch',async (input,options)=>{
    const url=new URL(input)
    const auth=new Headers(options.headers).get('authorization')
    if (url.hostname==='api.openai.com') {
      assert.equal(auth,'Bearer '+key)
      if (url.pathname==='/v1/models') return Response.json({data:[{id:'model'}]})
      assert.equal(url.pathname,'/v1/responses')
      return Response.json({status:'completed',output:[{type:'message',content:[
        {type:'output_text',text:'{"action":"square"}'}
      ]}]})
    }
    assert.equal(auth,'Bearer '+token)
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
  const keySaved=await settings(request({action:'save',provider:'openai',token:key}))
  assert.equal(keySaved.status,200)
  const keyCookie=keySaved.headers.get('set-cookie')
  assert.match(keyCookie,/HttpOnly.*SameSite=None.*Secure.*Partitioned/)
  assert.ok(!keyCookie.includes(key))
  assert.ok(!(await keySaved.text()).includes(key))
  const openai=keyCookie.split(';')[0]
  const result=await copilot(request({prompt:'Deixe em formato quadrado'},{cookie:openai}))
  assert.deepEqual(await result.json(),{action:'square'})
  assert.equal((await copilot(request({prompt:'Deixe em formato quadrado'},{cookie:openai,site:'https://elsewhere.invalid'}))).status,403)

  const saved=await settings(request({action:'save',provider:'dropbox',token,path:'/Studio'}))
  assert.equal(saved.status,200)
  assert.ok(!saved.headers.get('set-cookie').includes(token))
  const dropbox=saved.headers.get('set-cookie').split(';')[0]
  const options={cookie:openai+'; '+dropbox}
  assert.deepEqual(await (await settings(request({action:'status'},options))).json(),{ready:true,openai:true,dropbox:true})
  const list=await settings(request({action:'list'},options))
  assert.deepEqual((await list.json()).entries,[{id:'id:take',name:'Take.mp4',rev:'abc',size:4,tooLarge:false}])
  const download=await settings(request({action:'download',item:'id:take',rev:'abc'},options))
  assert.equal(await download.text(),'take')
  const reset=await settings(request({action:'reset',provider:'dropbox'},options))
  assert.match(reset.headers.get('set-cookie'),/^editup_browser_dropbox=;.*Max-Age=0/)
})

test('local HTTP credentials keep a same-site cookie',()=>{
  const key=Buffer.alloc(32,18)
  const cookie=credentialCookie(new Request('http://localhost:3000/api/browser-integrations'),'openai',
    {key:'sk-project-test'},key)
  assert.match(cookie,/SameSite=Strict/)
  assert.doesNotMatch(cookie,/; Secure|; Partitioned/)
})

test('credential save confirms the Preview can read the browser cookie',async t=>{
  const requests=[]
  t.mock.method(globalThis,'fetch',async (_input,options)=>{
    requests.push({body:JSON.parse(options.body),credentials:options.credentials})
    return requests.length===1
      ? Response.json({connected:true,message:'Chave verificada.'})
      : Response.json({ready:true,openai:true,dropbox:false})
  })
  const saved=await saveBrowserIntegration({provider:'openai',token:'test-only-key'})
  assert.equal(saved.status.openai,true)
  assert.deepEqual(requests.map(item=>item.body.action),['save','status'])
  assert.ok(requests.every(item=>item.credentials==='include'))
})

test('credential save reports when the Preview cannot read the browser cookie',async t=>{
  let requestCount=0
  t.mock.method(globalThis,'fetch',async ()=>{
    requestCount++
    return requestCount===1
      ? Response.json({connected:true,message:'Chave verificada.'})
      : Response.json({ready:true,openai:false,dropbox:false})
  })
  await assert.rejects(
    saveBrowserIntegration({provider:'openai',token:'test-only-key'}),
    /não ficou disponível neste Preview/
  )
  assert.equal(requestCount,2)
})
