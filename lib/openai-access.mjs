import {createClient} from '@supabase/supabase-js'
import {integrationConfig} from './integrations.mjs'
import {browserCredential,sameOrigin} from './browser-integrations.mjs'

export class OpenAIAccessError extends Error {
  constructor(status,message) {super(message);this.status=status}
}
const setup='Nenhuma chave OpenAI disponível. Cadastre uma na engrenagem ou defina OPENAI_API_KEY na Vercel.'

// Origem do próprio app: bloqueia uso a partir de páginas de outros sites.
// Não autentica clientes que não são navegadores; para isso use EDITUP_OPENAI_SERVER_ACCESS=admin.
export function sameSite(request) {
  const origin=request.headers.get('origin')
  if (origin) return origin===new URL(request.url).origin
  return request.headers.get('sec-fetch-site')==='same-origin'
}

export function serverKeyMode() {
  return process.env.EDITUP_OPENAI_SERVER_ACCESS==='admin' ? 'admin' : 'app'
}

export function serverKey() {
  return process.env.OPENAI_API_KEY?.trim() || null
}

export async function resolveOpenAIKey(request) {
  const personal=browserCredential(request,'openai')
  if (personal) {
    if (!sameOrigin(request)) throw new OpenAIAccessError(403,'Abra o editor na origem da instalação.')
    return {key:personal.key,source:'browser'}
  }
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) {
    const shared=serverKey()
    if (shared && serverKeyMode()==='app' && sameSite(request)) return {key:shared,source:'server'}
    throw new OpenAIAccessError(401,setup)
  }
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url||!key) throw new OpenAIAccessError(503,setup)
  const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const {data:{user},error}=await client.auth.getUser(token)
  if (error||!user||user.is_anonymous) throw new OpenAIAccessError(401,setup)
  const allowed=(process.env.EDITUP_ADMIN_USER_IDS||'').split(',').map(id=>id.trim())
  if (!allowed.includes(user.id)) throw new OpenAIAccessError(403,setup)
  const {values}=await integrationConfig('openai')
  if (!values.openai.key) throw new OpenAIAccessError(503,setup)
  return {key:values.openai.key,source:'admin'}
}

export async function openAIKey(request) {
  return (await resolveOpenAIKey(request)).key
}
