import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {startOAuth,readOAuth,finishOAuth,browse,limit} from '../lib/dropbox-service.mjs'
import {POST} from '../app/api/dropbox/route.js'
import {partBytes} from '../lib/media.mjs'
import {createProject} from '../lib/timeline.mjs'
import {makeSnapshot,readSnapshot} from '../lib/snapshot.mjs'

const config = {appKey:'test',appSecret:'test-only',redirect:'https://app.invalid/api/dropbox',key:randomBytes(32)}
const owner = randomUUID()
const space = randomUUID()
const path = '/Clientes/Equipe'
const root = {id:'id:root',name:'Equipe',path_lower:path.toLowerCase(),'.tag':'folder'}
const folder = {id:'id:folder',name:'Brutos',path_lower:root.path_lower+'/brutos','.tag':'folder'}
const file = {id:'id:video',name:'Take.mp4',rev:'123abc',size:4,path_lower:folder.path_lower+'/take.mp4','.tag':'file'}
const download = {action:'download',item:file.id,rev:file.rev}

test('OAuth binds state to encrypted browser cookie, workspace and PKCE',()=>{
  for (const invalid of ['/','../account','/a/../b','/a//b','id:root']) {
    assert.throws(()=>startOAuth(config,owner,space,invalid))
  }
  const flow = startOAuth(config,owner,space,path)
  const params = new URL(flow.url).searchParams
  const pending = readOAuth(config,flow.cookie,params.get('state'))
  assert.equal(pending.owner,owner)
  assert.equal(pending.space,space)
  assert.equal(params.get('code_challenge'),createHash('sha256').update(pending.verifier).digest('base64url'))
  assert.equal(params.get('token_access_type'),'offline')
  assert.doesNotMatch(params.get('scope'),/write/)
  assert.throws(()=>readOAuth(config,flow.cookie,'wrong'),{status:403})
  assert.throws(()=>readOAuth(config,flow.cookie.slice(4),pending.state),{status:403})
})

async function fixture(expires=3600) {
  const calls = []
  const state = {file:{...file},returned:{...file},home:'home'}
  const store = {
    insert(row){state.row=row},
    refresh(id,sealed_data){assert.equal(state.row.id,id);state.row.sealed_data=sealed_data},
    remove(id){assert.equal(state.row.id,id);state.row=null}
  }
  async function fetcher(url,init) {
    const method = url.split('/').pop()
    calls.push(method)
    if (method==='token') {
      if (init.body.has('refresh_token')) {
        assert.equal(init.body.get('refresh_token'),'private-refresh')
        return Response.json({access_token:'private-new',expires_in:3600})
      }
      return Response.json({access_token:'private-access',refresh_token:'private-refresh',expires_in:expires})
    }
    if (method==='get_current_account') return Response.json({account_id:'user',root_info:{home_namespace_id:state.home}})
    if (method==='get_metadata') {
      const key = JSON.parse(init.body).path
      return Response.json(new Map([[path,root],[root.id,root],[file.id,state.file],[folder.id,folder]]).get(key))
    }
    if (method==='list_folder') {
      const isRoot = JSON.parse(init.body).path===root.id
      return Response.json({entries:isRoot?[folder]:[],cursor:'private-cursor',has_more:!isRoot})
    }
    if (method==='continue') {
      assert.equal(JSON.parse(init.body).cursor,'private-cursor')
      return Response.json({entries:[state.file],has_more:false})
    }
    if (method==='download') {
      assert.equal(JSON.parse(init.headers['Dropbox-API-Arg']).path,'rev:'+file.rev)
      if (init.headers.Range && !state.ignoreRange) {
        assert.equal(init.headers.Range,'bytes='+partBytes+'-'+(partBytes+3))
        return new Response('tail',{status:206,headers:{
          'Content-Range':'bytes '+partBytes+'-'+(partBytes+3)+'/'+state.file.size,
          'Dropbox-API-Result':JSON.stringify(state.returned)
        }})
      }
      return new Response('take',{headers:{'Dropbox-API-Result':JSON.stringify(state.returned)}})
    }
    if (method==='revoke') return new Response()
    assert.fail(method)
  }
  const flow = startOAuth(config,owner,space,path)
  const pending = readOAuth(config,flow.cookie,new URL(flow.url).searchParams.get('state'))
  await finishOAuth(config,pending,'code',store,fetcher)
  return {calls,state,run: input=>browse(config,store,state.row,input,fetcher)}
}

test('server encrypts tokens, refreshes, binds cursors to a folder and revokes',async()=>{
  const {state,calls,run} = await fixture(1)
  assert.doesNotMatch(JSON.stringify(state.row),/private-/)
  const top = await run({action:'list'})
  assert.equal(calls.filter(x=>x==='token').length,2)
  assert.equal(top.entries[0].id,folder.id)
  const page = await run({action:'list',item:folder.id})
  assert.ok(page.cursor)
  assert.doesNotMatch(JSON.stringify(page),/private-/)
  await assert.rejects(run({action:'list',cursor:page.cursor}),{status:403})
  const next = await run({action:'list',cursor:page.cursor,item:folder.id})
  assert.equal(next.entries[0].rev,file.rev)
  const media = await run(download)
  assert.equal(media.headers.get('content-type'),'video/mp4')
  assert.equal(await media.text(),'take')
  assert.equal((await run({action:'disconnect'})).revoked,true)
  assert.equal(state.row,null)
  assert.equal(calls.at(-1),'revoke')
})

test('reject wrong workspace, namespace, sibling prefix, oversized and changed content',async()=>{
  const {state,calls,run} = await fixture()
  state.row.workspace_id=randomUUID()
  await assert.rejects(run(download),{status:403})
  state.row.workspace_id=space
  state.home='other'
  await assert.rejects(run(download),{status:403})
  state.home='home'
  state.file.path_lower=root.path_lower+'-other/take.mp4'
  await assert.rejects(run(download),{status:403})
  state.file={...file,size:limit+1}
  await assert.rejects(run(download),{status:413})
  state.file={...file,rev:'fff'}
  await assert.rejects(run(download),{status:409})
  assert.ok(!calls.includes('download'))
  state.file=file
  state.returned.rev='fff'
  await assert.rejects(run(download),{status:409})
})

test('snapshot keeps Dropbox identity and revision but strips unrelated provider data',async()=>{
  const source = {provider:'dropbox',space,id:file.id,rev:file.rev}
  const asset = {id:'src',name:file.name,kind:'video',duration:2,file:new File(['take'],file.name),
    source:{...source,extra:'private'}}
  const version = await makeSnapshot({project:createProject(),assets:[asset],at:0,selected:null,installed:[]},'Teste')
  assert.deepEqual(readSnapshot(version).assets[0].source,source)
})

test('Dropbox route refuses anonymous calls before provider access',async()=>{
  const result = await POST(new Request(config.redirect,{method:'POST'}))
  assert.equal(result.status,401)
  assert.match(result.headers.get('cache-control'),/no-store/)
})

test('route checks origin, Auth user and database ownership before starting OAuth', async t=>{
  const env = {
    DROPBOX_APP_KEY:config.appKey, DROPBOX_APP_SECRET:config.appSecret, DROPBOX_REDIRECT_URI:config.redirect,
    EDITUP_DROPBOX_ENCRYPTION_KEY:config.key.toString('hex'), NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',
    SUPABASE_SECRET_KEY:'sb_secret_test_only'
  }
  for (const [name,value] of Object.entries(env)) {
    const old = process.env[name]
    t.after(()=>{if (old===undefined) delete process.env[name]; else process.env[name]=old})
    process.env[name] = value
  }
  const calls = []
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    const url = new URL(input)
    calls.push(url.pathname)
    assert.equal(url.hostname,'supabase.invalid')
    if (url.pathname==='/auth/v1/user') {
      assert.equal(new Headers(init.headers).get('authorization'),'Bearer session')
      return Response.json({id:owner})
    }
    assert.equal(url.searchParams.get('owner_id'),'eq.'+owner)
    if (url.pathname==='/rest/v1/editup_workspaces') {
      return Response.json(url.searchParams.get('id')==='eq.'+space ? [{id:space}] : [])
    }
    assert.equal(url.pathname,'/rest/v1/editup_dropbox_connections')
    assert.equal(url.searchParams.get('workspace_id'),'eq.'+space)
    return Response.json([])
  })
  const start = (workspace,origin='https://app.invalid') => POST(new Request(config.redirect,{
    method:'POST',headers:{origin,authorization:'Bearer session'},
    body:JSON.stringify({action:'start',space:workspace,path})
  }))
  assert.equal((await start(space,'https://other.invalid')).status,403)
  assert.equal(calls.length,0)
  assert.equal((await start(randomUUID())).status,403)
  assert.equal(calls.length,2)
  const result = await start(space)
  assert.equal(result.status,200)
  assert.match(result.headers.get('set-cookie'),/HttpOnly; Secure/)
  assert.deepEqual(Object.keys(await result.json()),['url'])
})

test('Dropbox validates requested ranges and rejects ignored Range headers',async()=>{
  const {state,run} = await fixture()
  state.file.size=state.returned.size=partBytes+4
  const request={...download,offset:partBytes}
  await assert.rejects(run({...request,offset:1}),{status:416})
  await assert.rejects(run({...request,offset:2*partBytes}),{status:416})
  const response=await run(request)
  assert.equal(response.headers.get('content-length'),'4')
  assert.equal(await response.text(),'tail')
  state.ignoreRange=true
  await assert.rejects(run(request),{status:409})
})
