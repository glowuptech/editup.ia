import {createClient} from '@supabase/supabase-js'
import {guardRequest,json} from '../openai/route.mjs'

/** Paid/cloud compute endpoints require an actual Supabase user, not merely same-origin. */
export async function authorizeCloudRequest(request,bucket,limit){
  const blocked=guardRequest(request,{bucket,limit})
  if(blocked)return blocked
  const jwt=request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if(!jwt)return json({error:'Entre na sua conta para usar o motor AI-first.'},401)
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if(!url||!key)return json({error:'Configure a autenticação Supabase no servidor.'},503)
  try{
    const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
    const {data:{user},error}=await client.auth.getUser(jwt)
    if(error||!user||user.is_anonymous)return json({error:'Sessão inválida.'},401)
    const allowed=process.env.EDITUP_AI_FIRST_USER_IDS?.split(',').map(s=>s.trim()).filter(Boolean)
    if(!allowed?.length||!allowed.includes(user.id))return json({error:'Conta sem acesso ao motor AI-first. Configure EDITUP_AI_FIRST_USER_IDS no servidor.'},403)
    return null
  }catch{return json({error:'Não foi possível verificar sua sessão.'},503)}
}
