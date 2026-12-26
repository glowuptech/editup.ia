import {createClient} from '@supabase/supabase-js'
import {z} from 'zod'
import {integrationConfig} from '../../../lib/integrations.mjs'
import {browserCredential,sameOrigin} from '../../../lib/browser-integrations.mjs'
import {actions} from '../../../lib/copilot.mjs'

export const runtime='nodejs'
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const input=z.object({prompt:z.string().trim().min(1).max(1200)}).strict()
const output=z.object({action:z.enum(actions)}).strict()

export async function POST(request) {
  const personal=browserCredential(request,'openai')
  if (personal && !sameOrigin(request)) return reply({error:'Abra o editor na origem da instalação.'},403)
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!personal && !token) return reply({error:'Cadastre sua chave OpenAI na engrenagem para usar o GPT.'},401)
  const parsed=input.safeParse(await request.json().catch(()=>null))
  if (!parsed.success) return reply({error:'Informe um pedido entre 1 e 1.200 caracteres.'},400)

  try {
    let apiKey=personal?.key
    if (!apiKey) {
      const url=process.env.NEXT_PUBLIC_SUPABASE_URL
      const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      if (!url || !key) return reply({error:'Cadastre sua chave OpenAI na engrenagem.'},503)
      const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
      const {data:{user},error}=await client.auth.getUser(token)
      if (error || !user || user.is_anonymous) return reply({error:'Cadastre sua chave OpenAI na engrenagem.'},401)
      const allowed=(process.env.EDITUP_ADMIN_USER_IDS || '').split(',').map(id=>id.trim())
      if (!allowed.includes(user.id)) return reply({error:'Cadastre sua chave OpenAI na engrenagem.'},403)
      const {values}=await integrationConfig('openai')
      apiKey=values.openai.key
      if (!apiKey) return reply({error:'Configure a chave OpenAI na engrenagem.'},503)
    }

    const response=await fetch('https://api.openai.com/v1/responses',{
      method:'POST',signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store',
      headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
      body:JSON.stringify({
        model:process.env.EDITUP_OPENAI_MODEL || 'gpt-4.1-mini',
        store:false,max_output_tokens:100,
        instructions:'Classifique o pedido de edição como uma única ação. vertical = 9:16, horizontal = 16:9, square = 1:1, split = dividir a seleção no cursor, remove = excluir a seleção da sequência. Use unsupported para pedidos ambíguos, múltiplos, condicionais, que mencionem outro alvo ou requeiram análise da mídia. Classifique apenas pedidos explícitos de edição.',
        input:parsed.data.prompt,
        text:{format:{type:'json_schema',name:'editup_proposal',strict:true,schema:{
          type:'object',properties:{action:{type:'string',enum:actions}},required:['action'],additionalProperties:false
        }}}
      })
    })
    if (response.status===429) return reply({error:'A OpenAI atingiu o limite de uso. Confira a cota na engrenagem.'},429)
    if (!response.ok) return reply({error:'A OpenAI recusou a consulta. Verifique a chave e o modelo na configuração.'},502)
    const result=await response.json()
    const message=result.output?.find(item=>item.type==='message')
    const text=message?.content?.find(part=>part.type==='output_text')?.text
    if (result.status!=='completed' || !text) return reply({error:'O GPT não retornou uma proposta completa.'},502)
    return reply(output.parse(JSON.parse(text)))
  } catch {
    return reply({error:'Não foi possível obter uma proposta do GPT. Tente novamente.'},502)
  }
}
