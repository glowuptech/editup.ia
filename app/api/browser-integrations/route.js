import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {overLimit} from '../../../lib/openai/route.mjs'
import {browserCredential,browserKey,credentialCookie,sameOrigin} from '../../../lib/browser-integrations.mjs'
import {authorizeDropboxToken,browseAuthorized,DropboxError} from '../../../lib/dropbox-service.mjs'

// Chaves pessoais ficam em cookies cifrados e HttpOnly; OPENAI_API_KEY continua server-side.
export const runtime='nodejs'
const provider=z.enum(['dropbox','anthropic'])
const secret=z.string().trim().min(8).max(1800).regex(/^[\x21-\x7e]+$/)
const item=z.string().regex(/^id:[A-Za-z0-9_-]{1,200}$/)
const body=z.discriminatedUnion('action',[
  z.object({action:z.literal('status')}),
  z.object({action:z.literal('check'),provider}),
  z.object({action:z.literal('reset'),provider}),
  z.object({action:z.literal('save'),provider,token:secret,path:z.string().trim().max(500).optional()}),
  z.object({action:z.literal('list'),item:item.optional(),cursor:z.string().max(16384).optional()}),
  z.object({action:z.literal('download'),item,offset:z.int().nonnegative().optional(),rev:z.string().regex(/^[a-f0-9]{1,100}$/i)})
])
function reply(data,status=200,cookie) {
  const headers={'Cache-Control':'private, no-store'}
  if (cookie) headers['Set-Cookie']=cookie
  return Response.json(data,{status,headers})
}

async function verifyAnthropicKey(token,request) {
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(token) || token.startsWith('sk-ant-admin'))
    return {error:'A chave Anthropic não tem um formato válido.',status:400}
  const response=await fetch('https://api.anthropic.com/v1/models?limit=1',{
    headers:{'x-api-key':token,'anthropic-version':'2023-06-01'},
    signal:AbortSignal.any([request.signal,AbortSignal.timeout(10000)]),cache:'no-store',redirect:'error',
  })
  if (response.ok) return {ok:true}
  if (response.status===401||response.status===403) return {error:'A Anthropic recusou essa chave ou ela não tem permissão para consultar modelos.',status:401}
  if (response.status===429) return {error:'Limite de requisições da Anthropic atingido. Tente novamente em instantes.',status:429}
  return {error:'Não foi possível validar a chave Anthropic agora.',status:502}
}

export async function POST(request) {
  if (!sameOrigin(request)) return reply({error:'Abra o editor na origem da instalação.'},403)
  const parsed=body.safeParse(await request.json().catch(()=>null))
  if (!parsed.success) return reply({error:'Confira as credenciais e o caminho da pasta.'},400)
  const input=parsed.data
  const key=browserKey()
  const dropbox=browserCredential(request,'dropbox',key)
  const anthropic=browserCredential(request,'anthropic',key)
  if (input.action==='status') return reply({ready:!!key,dropbox:!!dropbox,anthropic:!!anthropic})
  if (!key) return reply({error:'Configure EDITUP_BROWSER_INTEGRATIONS_KEY na Vercel para habilitar o cadastro.'},503)
  if (input.provider==='anthropic' && input.action==='save' && overLimit(request,'anthropic-settings',10))
    return reply({error:'Muitas tentativas de configuração. Aguarde um minuto e tente novamente.'},429)
  try {
    if (input.action==='reset') return reply({connected:false},200,credentialCookie(request,input.provider,null,key))
    if (input.action==='save' && input.provider==='anthropic') {
      const verified=await verifyAnthropicKey(input.token,request)
      if (!verified.ok) return reply({error:verified.error},verified.status)
      return reply({connected:true,message:'Chave Anthropic validada e salva neste navegador.'},200,
        credentialCookie(request,'anthropic',input.token,key))
    }
    if (input.action==='save') {
      const path=input.path
      if (!path?.startsWith('/') || /[\\\x00-\x1f]/.test(path) ||
        path.slice(1).split('/').some(part=>!part || part==='.' || part==='..')) {
        return reply({error:'Informe uma subpasta, por exemplo /Clientes/Estúdio.'},400)
      }
      const value={...await authorizeDropboxToken(input.token,path),scope:randomUUID()}
      return reply({connected:true,message:'Pasta do Dropbox verificada.'},200,credentialCookie(request,input.provider,value,key))
    }
    if (!dropbox) return reply({error:'Cadastre o Dropbox na engrenagem.'},409)
    const result=await browseAuthorized(key,'browser:'+dropbox.scope,dropbox,input)
    return result instanceof Response ? result : reply(result)
  } catch (error) {
    if (error instanceof DropboxError) return reply({error:error.message},error.status)
    if (error.name==='TimeoutError'||error.name==='AbortError') return reply({error:'A verificação da chave demorou demais. Tente novamente.'},504)
    if (error.status===401) return reply({error:'Token do Dropbox expirado ou inválido. Cadastre um novo token.'},401)
    if (error.status===409) return reply({error:'A pasta ou o item está indisponível. Confira o caminho e as permissões.'},409)
    return reply({error:'Não foi possível verificar a integração. Confira o acesso e tente novamente.'},502)
  }
}
