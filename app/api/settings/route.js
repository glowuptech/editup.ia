import {createClient} from '@supabase/supabase-js'
import {z} from 'zod'
import {integrationConfig, providers, schemas} from '../../../lib/integrations.mjs'
import {checkProvider, IntegrationError, usageReport} from '../../../lib/provider-checks.mjs'
import {defaultLimit} from '../../../lib/media.mjs'

export const runtime='nodejs'
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const operation=z.discriminatedUnion('action',[
  z.object({action:z.literal('status')}).strict(),
  z.object({action:z.literal('check'),provider:z.enum(['blob','openai','reports'])}).strict(),
  z.object({action:z.literal('save'),provider:z.enum(providers),value:z.unknown()}).strict(),
  z.object({action:z.literal('reset'),provider:z.enum(providers)}).strict()
])
const ids=value=>value?.split(',').map(id=>id.trim()).filter(Boolean) || []

export async function POST(request) {
  const jwt=request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!jwt) return json({error:'Entre para continuar.'},401)
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return json({error:'Configure o Supabase no servidor.'},503)
  const parsed=operation.safeParse(await request.json().catch(()=>null))
  if (!parsed.success) return json({error:'Operação inválida.'},400)
  const {action,provider,value}=parsed.data
  try {
    const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
    const {data:{user},error}=await db.auth.getUser(jwt)
    if (error || !user || user.is_anonymous) return json({error:'Entre novamente para verificar as conexões.'},401)
    const admin=ids(process.env.EDITUP_ADMIN_USER_IDS).includes(user.id)
    if (!admin && action!=='status' && !(action==='check' && provider==='blob')) {
      return json({error:'Somente administradores têm acesso.'},403)
    }
    const allow=ids(process.env.EDITUP_BLOB_USER_IDS)
    const blobAllowed=!allow.length || allow.includes(user.id)
    const {values,sources,write}=await integrationConfig(provider)
    if (action==='status') {
      const visible=admin ? providers : ['blob','dropbox']
      return json({
        admin,editable:admin && !!write,blobAllowed,
        limit:Number(process.env.EDITUP_BLOB_MAX_BYTES || defaultLimit),
        dropboxReady:!!process.env.SUPABASE_SECRET_KEY && /^[a-f0-9]{64}$/i.test(process.env.EDITUP_DROPBOX_ENCRYPTION_KEY),
        sources:Object.fromEntries(visible.map(id=>[id,sources[id]]))
      })
    }
    if (action==='check') {
      if (provider==='blob' && !blobAllowed) return json({error:'Conta sem permissão para usar o Blob.'},403)
      if (sources[provider]==='missing') return json({error:'Configure esta integração primeiro.'},409)
      if (provider==='reports') return json({report:await usageReport(values.reports)})
      return json({message:await checkProvider(provider,values[provider],user.id)})
    }
    if (!write) return json({error:'Configure a chave de criptografia e a chave de servidor do Supabase.'},503)
    if (action==='reset') {
      await write(provider,null)
      return json({message:'Configuração do painel removida. As variáveis do servidor voltam a valer.'})
    }
    const checked=schemas[provider].safeParse(value)
    if (!checked.success) return json({error:'Confira o formato e preencha todos os campos.'},400)
    if (provider==='dropbox') {
      const redirect=new URL(checked.data.redirect)
      if (redirect.origin!==request.headers.get('origin') || redirect.href!==redirect.origin+'/api/dropbox' ||
          (redirect.protocol!=='https:' && !['localhost','127.0.0.1'].includes(redirect.hostname))) {
        return json({error:'Use a URL de retorno desta instalação.'},400)
      }
    } else if (provider==='reports') {
      await usageReport(checked.data)
    } else {
      await checkProvider(provider,checked.data,user.id)
    }
    await write(provider,checked.data)
    return json({message:provider==='dropbox'?'Aplicativo salvo. Autorize a pasta para verificar o acesso.':'Credenciais verificadas e salvas.'})
  } catch(e) {
    if (e instanceof IntegrationError) return json({error:e.message},422)
    if (e?.code==='PGRST205' || e?.code==='42P01') return json({error:'Aplique a migração editup_integrations no Supabase.'},503)
    return json({error:'Falha ao acessar a integração. Confira a conexão, as chaves e as permissões.'},502)
  }
}
