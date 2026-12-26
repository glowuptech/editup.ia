import {integrationConfig} from '../../../lib/integrations.mjs'
import {createClient} from '@supabase/supabase-js'
import {z} from 'zod'
import {browse, DropboxError, finishOAuth, readOAuth, startOAuth} from '../../../lib/dropbox-service.mjs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const cookieName = 'editup_dbx_oauth'
const json = (body,status=200,extra={}) => Response.json(body,{
  status,headers:{'Cache-Control':'private, no-store',...extra}
})
const id = z.string().regex(/^id:[A-Za-z0-9_-]{1,200}$/)
const schema = z.discriminatedUnion('action',[
  z.object({action:z.literal('status')}),
  z.object({action:z.literal('check')}),
  z.object({action:z.literal('start'),path:z.string().trim().min(1).max(500)}),
  z.object({action:z.literal('list'),item:id.optional(),cursor:z.string().max(16384).optional()}),
  z.object({action:z.literal('download'),item:id,offset:z.int().nonnegative().optional(),rev:z.string().regex(/^[a-f0-9]{1,100}$/i)}),
  z.object({action:z.literal('disconnect')})
]).and(z.object({space:z.uuid()}))

function trustedTransport(endpoint) {
  return endpoint.protocol==='https:' || (endpoint.protocol==='http:' &&
    ['localhost','127.0.0.1'].includes(endpoint.hostname))
}

async function configuration() {
  const {values}=await integrationConfig('dropbox')
  const {appKey,appSecret,redirect}=values.dropbox
  const {EDITUP_DROPBOX_ENCRYPTION_KEY:key,NEXT_PUBLIC_SUPABASE_URL:url,
    SUPABASE_SECRET_KEY:secret} = process.env
  if (appKey && appSecret && redirect && /^[a-f\d]{64}$/i.test(key) && url && secret?.startsWith('sb_secret_')) {
    const target = new URL(redirect)
    if (target.pathname==='/api/dropbox' && !target.search && !target.hash &&
        trustedTransport(target) && trustedTransport(new URL(url))) {
      return {appKey,appSecret,redirect,key:Buffer.from(key,'hex'),
        db:createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})}
    }
  }
  throw new DropboxError('Dropbox não configurado no servidor. Verifique as variáveis e a migração.',503)
}

// The server credential bypasses RLS. Explicitly check both keys on every operation.
async function workspace(db,owner,space) {
  const scope = query => query.eq('owner_id',owner).eq('workspace_id',space)
  const {data} = await db.from('editup_workspaces').select('id').eq('owner_id',owner).eq('id',space)
    .maybeSingle().throwOnError()
  if (!data) throw new DropboxError('Espaço indisponível.',403)
  const table = () => db.from('editup_dropbox_connections')
  return {
    async read() {
      return (await scope(table().select('*')).maybeSingle().throwOnError()).data
    },
    insert: row => table().insert(row).throwOnError(),
    refresh: (id,sealed_data) => scope(table().update({sealed_data})).eq('id',id).select('id').single().throwOnError(),
    remove: id => scope(table().delete()).eq('id',id).throwOnError()
  }
}

function cookie(value,config) {
  return cookieName+'='+value+'; Path=/api/dropbox; Max-Age='+(value?600:0)+
    '; SameSite=Lax; HttpOnly'+(config?.redirect.startsWith('https:')?'; Secure':'')
}

function safeError(e) {
  if (e instanceof DropboxError) return e
  if (e?.code==='PGRST205' || e?.code==='42P01') return new DropboxError('Aplique a migração do Dropbox no Supabase.',503)
  if (e?.status===429) return new DropboxError('Limite do Dropbox atingido. Aguarde e tente novamente.',429)
  if (e?.status===409) return new DropboxError('Pasta ou revisão indisponível. Confira o caminho e o acesso.',409)
  if (e?.status===401) return new DropboxError('Acesso recusado. Desconecte e autorize novamente.',401)
  return new DropboxError('Não foi possível concluir a operação. Verifique a conexão e a configuração do servidor.',502)
}

export async function POST(request) {
  try {
    const jwt = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    if (!jwt) return json({error:'Entre na sua conta para continuar.'},401)
    const config = await configuration()
    if (request.headers.get('origin')!==new URL(config.redirect).origin) return json({error:'Origem diferente da URL cadastrada.'},403)
    const parsed = schema.safeParse(await request.json().catch(()=>null))
    if (!parsed.success) return json({error:'Solicitação inválida.'},400)
    const input = parsed.data
    const {data:{user},error} = await config.db.auth.getUser(jwt)
    if (error || !user) return json({error:'Sessão inválida. Entre novamente.'},401)
    const store = await workspace(config.db,user.id,input.space)
    const row = await store.read()
    if (input.action==='status') return json({connected:!!row})
    if (input.action==='start') {
      if (row) return json({error:'Desconecte a biblioteca atual antes de trocar de pasta.'},409)
      const auth = startOAuth(config,user.id,input.space,input.path)
      return json({url:auth.url},200,{'Set-Cookie':cookie(auth.cookie,config)})
    }
    if (!row && input.action==='check') return json({connected:false})
    if (!row) return json({error:'Conecte o Dropbox a este espaço.'},409)
    const result = await browse(config,store,row,input)
    return result instanceof Response ? result : json(result)
  } catch (error) {
    const safe = safeError(error)
    return json({error:safe.message},safe.status)
  }
}

// This callback opens in a separate tab so the unsaved editor stays mounted.
export async function GET(request) {
  let config
  function finish(message,status) {
    return new Response(message+' Volte ao EditUp.IA e clique em “Verificar conexão”.',{
      status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store',
        'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",
        'Set-Cookie':cookie('',config)}
    })
  }
  try {
    config = await configuration()
    const query = new URL(request.url).searchParams
    const pending = readOAuth(config,request.cookies.get(cookieName)?.value,query.get('state'))
    const code = query.get('code')
    if (!code || query.has('error')) return finish('Autorização cancelada.',400)
    const store = await workspace(config.db,pending.owner,pending.space)
    if (await store.read()) return finish('Este espaço já possui uma conexão.',409)
    await finishOAuth(config,pending,code,store)
    return finish('Pasta do Dropbox conectada.',200)
  } catch (error) {
    const safe = safeError(error)
    return finish(safe.message,safe.status)
  }
}
