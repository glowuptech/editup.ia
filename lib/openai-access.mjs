import {createClient} from '@supabase/supabase-js'
import {integrationConfig} from './integrations.mjs'
import {browserCredential,sameOrigin} from './browser-integrations.mjs'

export class OpenAIAccessError extends Error {
  constructor(status,message) {super(message);this.status=status}
}
const setup='Cadastre uma chave OpenAI na engrenagem.'

export async function openAIKey(request) {
  const personal=browserCredential(request,'openai')
  if (personal) {
    if (!sameOrigin(request)) throw new OpenAIAccessError(403,'Abra o editor na origem da instalação.')
    return personal.key
  }
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) throw new OpenAIAccessError(401,setup)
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
  return values.openai.key
}
