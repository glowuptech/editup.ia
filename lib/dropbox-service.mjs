// Server only. Never serialize provider errors or account credentials to the client.
import {createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID} from 'node:crypto'
import {defaultLimit, partBytes, formatSize} from './media.mjs'
import {dropboxRpc} from './dropbox.mjs'

const scopes = 'account_info.read files.metadata.read files.content.read'
const formats = new Map(Object.entries({
  mov:'video/quicktime', mp4:'video/mp4', m4v:'video/mp4', webm:'video/webm',
  mp3:'audio/mpeg', wav:'audio/wav', m4a:'audio/mp4', ogg:'audio/ogg', aac:'audio/aac',
  jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', gif:'image/gif'
}))
export const limit = defaultLimit
export class DropboxError extends Error {
  constructor(message, status=400) { super(message); this.status = status }
}
const fail = (message,status) => {throw new DropboxError(message,status)}
const random = () => randomBytes(32).toString('base64url')

function seal(key, context, data) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(Buffer.from(context))
  return Buffer.concat([iv,cipher.update(JSON.stringify(data)),cipher.final(),cipher.getAuthTag()]).toString('base64url')
}

function open(key, context, value) {
  try {
    const bytes = Buffer.from(value,'base64url')
    const cipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12))
    cipher.setAAD(Buffer.from(context))
    cipher.setAuthTag(bytes.subarray(-16))
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString())
  } catch { fail('Autorização inválida. Inicie a conexão novamente.',403) }
}

export function startOAuth(config, owner, space, path) {
  if (!path.startsWith('/') || path.length>500 || /[\\\x00-\x1f]/.test(path) ||
      path.slice(1).split('/').some(part => !part || part==='.' || part==='..')) {
    fail('Informe uma subpasta, por exemplo /Clientes/Estúdio, sem barra no final.')
  }
  const verifier = random()
  const state = random()
  const params = new URLSearchParams({
    client_id:config.appKey, response_type:'code', token_access_type:'offline',
    redirect_uri:config.redirect, scope:scopes, state, code_challenge_method:'S256',
    code_challenge:createHash('sha256').update(verifier).digest('base64url')
  })
  const cookie = seal(config.key,'oauth',{owner,space,path,state,verifier,expires:Date.now()+600000})
  return {url:'https://www.dropbox.com/oauth2/authorize?'+params,cookie}
}

export function readOAuth(config, cookie, state) {
  const pending = open(config.key,'oauth',cookie)
  if (!state || pending.state !== state || Date.now() >= pending.expires) fail('Autorização expirada ou inválida.',403)
  return pending
}

async function exchange(config, fields, fetcher) {
  const response = await fetcher('https://api.dropboxapi.com/oauth2/token',{
    method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000),
    body:new URLSearchParams({client_id:config.appKey,client_secret:config.appSecret,...fields})
  })
  if (!response.ok) {
    const result = await response.json().catch(()=>({}))
    if (result.error === 'invalid_grant') fail('A autorização expirou ou foi revogada. Conecte novamente.',401)
    fail('Não foi possível autorizar o acesso ao Dropbox.',502)
  }
  const result = await response.json()
  if (!result.access_token || !Number.isFinite(result.expires_in)) fail('Resposta incompleta do Dropbox.',502)
  return {access:result.access_token,refresh:result.refresh_token,expires:Date.now()+result.expires_in*1000}
}

async function revoke(access, fetcher) {
  const response = await fetcher('https://api.dropboxapi.com/2/auth/token/revoke',{
    method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+access}
  })
  if (!response.ok && response.status!==401) fail('Falha ao revogar a conexão. Tente novamente.',502)
  return response.ok
}

const context = row => ['connection',row.owner_id,row.workspace_id,row.id].join(':')
export async function finishOAuth(config, pending, code, store, fetcher=fetch) {
  const {space,owner,verifier,path} = pending
  const tokens = await exchange(config,{
    code,grant_type:'authorization_code',redirect_uri:config.redirect,code_verifier:verifier
  },fetcher)
  try {
    if (!tokens.refresh) fail('O Dropbox não autorizou acesso offline.')
    const account = await dropboxRpc(tokens.access,'users/get_current_account',null,fetcher)
    const root = await dropboxRpc(tokens.access,'files/get_metadata',{path},fetcher)
    if (root['.tag']!=='folder' || !root.id || !root.path_lower || !account.account_id || !account.root_info?.home_namespace_id) {
      fail('Escolha uma pasta disponível no Dropbox.')
    }
    const row = {id:randomUUID(),workspace_id:space,owner_id:owner}
    const data = {...tokens,root:root.id,account:account.account_id,home:account.root_info.home_namespace_id}
    await store.insert({...row,sealed_data:seal(config.key,context(row),data)})
  } catch (error) {
    await revoke(tokens.access,fetcher).catch(()=>{})
    throw error
  }
}

function checkEntry(entry, root) {
  const path = entry.path_lower
  if (!root || !path || !path.startsWith(root+'/') || path.split('/').slice(1).some(p=>!p || p==='.' || p==='..')) {
    fail('Item fora da pasta autorizada.',403)
  }
}

function mediaType(entry) {
  return formats.get(entry.name.split('.').pop().toLowerCase())
}

export async function browse(config, store, row, input, fetcher=fetch) {
  const binding = context(row)
  const data = open(config.key,binding,row.sealed_data)
  const encode = () => seal(config.key,binding,data)
  if (data.expires <= Date.now()+60000 || input.action==='disconnect') {
    try {
      const token = await exchange(config,{grant_type:'refresh_token',refresh_token:data.refresh},fetcher)
      Object.assign(data,token,{refresh:token.refresh ?? data.refresh})
      await store.refresh(row.id,encode())
    } catch (e) {
      if (input.action!=='disconnect' || !(e instanceof DropboxError) || e.status!==401) throw e
      await store.remove(row.id)
      return {disconnected:true,revoked:false}
    }
  }
  if (input.action==='disconnect') {
    const revoked = await revoke(data.access,fetcher)
    await store.remove(row.id)
    return {disconnected:true,revoked}
  }
  return browseAuthorized(config.key,binding,data,input,fetcher)
}

export async function authorizeDropboxToken(access,path,fetcher=fetch) {
  const account=await dropboxRpc(access,'users/get_current_account',null,fetcher)
  const root=await dropboxRpc(access,'files/get_metadata',{path},fetcher)
  if (root['.tag']!=='folder' || !root.id || !root.path_lower || !account.account_id || !account.root_info?.home_namespace_id) {
    fail('Escolha uma subpasta acessível no Dropbox.')
  }
  return {access,root:root.id,account:account.account_id,home:account.root_info.home_namespace_id}
}

export async function browseAuthorized(key,binding,data,input,fetcher=fetch) {
  const rpc = (name,args) => dropboxRpc(data.access,name,args,fetcher)
  const metadata = path => rpc('files/get_metadata',{path})
  const account = await rpc('users/get_current_account',null)
  if (account.account_id!==data.account || account.root_info?.home_namespace_id!==data.home) {
    fail('A conta ou a pasta pessoal mudou. Reconecte o Dropbox.',403)
  }
  const root = await metadata(data.root)
  if (!root.path_lower || root.id!==data.root || root['.tag']!=='folder') fail('Pasta indisponível.',409)
  if (input.action==='check') return {connected:true,root:root.name}
  const item = input.item ? await metadata(input.item) : root
  if (input.item && item.id!==input.item) fail('O item mudou. Atualize a pasta.',409)
  if (item.id!==root.id) checkEntry(item,root.path_lower)

  if (input.action==='download') {
    const type = mediaType(item)
    if (item['.tag']!=='file' || !type || item.is_downloadable===false) fail('Mídia não suportada.')
    if (item.rev!==input.rev) fail('O arquivo mudou. Atualize a pasta antes de importar.',409)
    if (!item.size || item.size>limit) fail('Use um arquivo de até '+formatSize(limit)+'.',413)
    const start = input.offset ?? 0
    if (start<0 || start>=item.size || start%partBytes!==0) fail('Intervalo inválido.',416)
    const end = Math.min(start+partBytes,item.size)-1
    const partial = item.size>partBytes
    const range = partial ? {Range:'bytes='+start+'-'+end} : {}
    const result = await fetcher('https://content.dropboxapi.com/2/files/download',{
      method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(120000),
      headers:{...range,Authorization:'Bearer '+data.access,'Dropbox-API-Arg':JSON.stringify({path:'rev:'+item.rev})}
    })
    if (!result.ok) throw Object.assign(new Error('Download indisponível.'),{status:result.status})
    try {
      if (partial && (result.status!==206 || result.headers.get('content-range')!=='bytes '+start+'-'+end+'/'+item.size)) {
        fail('O Dropbox não confirmou o intervalo solicitado.',409)
      }
      const returned = JSON.parse(result.headers.get('Dropbox-API-Result'))
      if (returned?.id!==item.id || returned.rev!==item.rev || returned.size!==item.size ||
          returned.path_lower!==item.path_lower || !result.body) fail('O arquivo mudou durante a importação.',409)
      return new Response(result.body,{headers:{
        'Content-Type':type,'Content-Disposition':'attachment','Cache-Control':'private, no-store',
        'X-Content-Type-Options':'nosniff','Content-Length':String(end-start+1)
      }})
    } catch (error) {
      await result.body?.cancel()
      throw error
    }
  }

  if (item['.tag']!=='folder') fail('Pasta inválida.')
  const scope = JSON.stringify(['page',binding,item.id,item.path_lower])
  const page = input.cursor
    ? await rpc('files/list_folder/continue',{cursor:open(key,scope,input.cursor)})
    : await rpc('files/list_folder',{path:item.id,recursive:false,include_deleted:false,limit:100})
  const entries = []
  for (const entry of page.entries) {
    if (entry['.tag']==='deleted') continue
    checkEntry(entry,item.path_lower)
    if (entry.path_lower.slice(item.path_lower.length+1).includes('/')) fail('Pasta inconsistente. Atualize a lista.',409)
    const {id,name,rev,size} = entry
    if (entry['.tag']==='folder') entries.push({id,name,folder:true})
    else if (entry['.tag']==='file' && mediaType(entry) && entry.is_downloadable!==false) {
      entries.push({id,name,rev,size,tooLarge:size>limit})
    }
  }
  return {folder:item.name,root:root.name,entries,
    cursor:page.has_more ? seal(key,scope,page.cursor) : null}
}
