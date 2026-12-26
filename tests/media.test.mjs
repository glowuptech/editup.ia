import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {getPayloadFromClientToken} from '@vercel/blob/client'
import {POST} from '../app/api/media/route.js'
import {restoreOriginals,uploadOriginals} from '../lib/cloud-media.mjs'
import {createProject} from '../lib/timeline.mjs'
import {defaultLimit,partBytes} from '../lib/media.mjs'
import {downloadFile} from '../lib/dropbox-download.mjs'

const owner = randomUUID()
const space = randomUUID()
const payload = {action:'prepare',space,type:'video/mp4',digest:'b'.repeat(64),size:200*1024**2}
const pathname = 'editup/'+owner+'/'+space+'/'+payload.digest+'.mp4'
const call = (fields={},jwt='test-session') => POST(new Request('https://editor.invalid/api/media',{
  method:'POST',headers:{Authorization:'Bearer '+jwt},body:JSON.stringify({...payload,...fields})
}))

test('user JWT, space ownership and private store checks precede file access',async t=>{
  const env = {
    BLOB_READ_WRITE_TOKEN:'vercel_blob_rw_test_placeholder',
    NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',
    EDITUP_BLOB_USER_IDS:owner,EDITUP_BLOB_MAX_BYTES:String(defaultLimit)
  }
  for (const [key,value] of Object.entries(env)) {
    const old=process.env[key]
    t.after(()=>{if(old===undefined) delete process.env[key]; else process.env[key]=old})
    process.env[key]=value
  }
  let queries=0, existing=null, signed=false
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    const url = new URL(input)
    if (url.hostname==='supabase.invalid') {
      assert.equal(new Headers(init.headers).get('authorization'),'Bearer test-session')
      if (url.pathname==='/auth/v1/user') return Response.json({id:owner})
      assert.equal(url.pathname,'/rest/v1/editup_workspaces')
      assert.equal(url.searchParams.get('owner_id'),'eq.'+owner)
      return Response.json(url.searchParams.get('id')==='eq.'+space?[{id:space}]:[])
    }
    queries++
    if (url.pathname.endsWith('/signed-token')) {
      const data=JSON.parse(init.body)
      assert.deepEqual(data.operations,['get'])
      assert.equal(data.pathname,pathname)
      signed=true
      const token=Buffer.from(JSON.stringify({...data,storeId:'test'})).toString('base64url')
      return Response.json({delegationToken:token+'.test',clientSigningToken:Buffer.alloc(32,1).toString('base64url'),validUntil:data.validUntil})
    }
    assert.equal(url.searchParams.get('url'),pathname)
    return existing ? Response.json(existing) : Response.json({error:{code:'not_found'}},{status:404})
  })
  assert.equal((await call({},'')).status,401)
  assert.equal((await call({space:randomUUID()})).status,403)
  assert.equal((await call({size:defaultLimit+1})).status,413)
  assert.equal((await call({pathname:'other'})).status,400)
  assert.equal((await call({type:'text/html'})).status,400)
  assert.equal(queries,0)
  const result=await (await call()).json()
  assert.equal(result.pathname,pathname,JSON.stringify(result))
  const constraints=getPayloadFromClientToken(result.uploadToken)
  assert.equal(constraints.pathname,pathname)
  assert.equal(constraints.allowOverwrite,false)
  assert.equal(constraints.maximumSizeInBytes,payload.size)
  assert.deepEqual(constraints.allowedContentTypes,[payload.type])
  assert.equal((await call({action:'verify'})).status,404)
  existing={pathname,size:payload.size,url:'https://test.public.blob.vercel-storage.com/'+pathname}
  assert.equal((await call({action:'read'})).status,409)
  assert.equal(signed,false)
  existing.url=existing.url.replace('.public.','.private.')
  assert.deepEqual(await (await call()).json(),{ready:true})
  assert.equal((await call({action:'verify',size:30})).status,409)
  const read = await (await call({action:'read'})).json()
  assert.ok(signed)
  assert.ok(read.url?.startsWith(existing.url+'?'),JSON.stringify(read))
})

test('upload queue stops on cancellation, restores checked files and rejects changed bytes',async t=>{
  const file=new File(['take'],'one.mp4',{type:'video/mp4'})
  const assets=['one','two'].map(id=>({id,file,name:file.name,kind:'video',duration:1}))
  const session={assets,installed:[],project:createProject(),at:0,selected:null}
  const client={auth:{getSession:async()=>({data:{session:{access_token:'test-session'}}})}}
  const options={client,space,report(){},signal:new AbortController().signal}
  let saved=false, content='take'
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    if (url==='https://storage.invalid') return new Response(content)
    const body=JSON.parse(init.body)
    if (body.action==='read') return Response.json({url:'https://storage.invalid'})
    if (!saved) return Response.json({pathname:'private',uploadToken:'test'})
    return Response.json({ready:true})
  })
  const stop=new AbortController()
  let count=0
  await assert.rejects(uploadOriginals(session,'A',{...options,signal:stop.signal,put:async()=>{
    count++;stop.abort()
  }}),{name:'AbortError'})
  assert.equal(count,1)
  const snapshot=await uploadOriginals(session,'B',{...options,put:async()=>{count++;saved=true}})
  assert.equal(count,2)
  assert.equal((await restoreOriginals(snapshot,options)).assets.length,2)
  content='xxxx'
  await assert.rejects(restoreOriginals(snapshot,options),/original/)
})

test('Dropbox import uses ordered ranges, detects incomplete parts and respects cancellation',async()=>{
  const entry={name:'Take.mp4',id:'id:test',rev:'abc',size:partBytes+4}
  const controller=new AbortController()
  const offsets=[]
  const api=async(_,body)=>{
    offsets.push(body.offset)
    assert.equal(body.rev,entry.rev)
    return new Response(body.offset?'tail':new Uint8Array(partBytes),{headers:{'content-type':'video/mp4'}})
  }
  const result=await downloadFile(api,entry,controller.signal,()=>{})
  assert.equal(await result.slice(-4).text(),'tail')
  assert.equal(result.size,entry.size)
  assert.deepEqual(offsets,[0,partBytes])
  await assert.rejects(downloadFile(async()=>new Response('x'),entry,controller.signal,()=>{}))
  await assert.rejects(downloadFile(api,entry,controller.signal,()=>controller.abort()))
  assert.equal(offsets.length,3)
})
