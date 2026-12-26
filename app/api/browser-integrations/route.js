import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {browserCredential,browserKey,credentialCookie,sameOrigin} from '../../../lib/browser-integrations.mjs'
import {authorizeDropboxToken,browseAuthorized,DropboxError} from '../../../lib/dropbox-service.mjs'
import {checkProvider,IntegrationError} from '../../../lib/provider-checks.mjs'

export const runtime='nodejs'
const provider=z.enum(['openai','dropbox'])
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

export async function POST(request) {
  if (!sameOrigin(request)) return reply({error:'Abra o editor na origem da instalação.'},403)
  const parsed=body.safeParse(await request.json().catch(()=>null))
  if (!parsed.success) return reply({error:'Confira as credenciais e o caminho da pasta.'},400)
  const input=parsed.data
  const key=browserKey()
  const openai=browserCredential(request,'openai',key)
  const dropbox=browserCredential(request,'dropbox',key)
  if (input.action==='status') return reply({ready:!!key,openai:!!openai,dropbox:!!dropbox})
  if (!key) return reply({error:'Configure EDITUP_BROWSER_INTEGRATIONS_KEY na Vercel para habilitar o cadastro.'},503)
  try {
    if (input.action==='reset') return reply({connected:false},200,credentialCookie(request,input.provider,null,key))
    if (input.action==='save') {
      let value,message
      if (input.provider==='openai') {
        if (!/^sk-(?!admin-)/.test(input.token)) return reply({error:'Use uma chave de API do projeto OpenAI.'},400)
        value={key:input.token}
        message=await checkProvider('openai',value)
      } else {
        const path=input.path
        if (!path?.startsWith('/') || /[\\\x00-\x1f]/.test(path) ||
          path.slice(1).split('/').some(part=>!part || part==='.' || part==='..')) {
          return reply({error:'Informe uma subpasta, por exemplo /Clientes/Estúdio.'},400)
        }
        value={...await authorizeDropboxToken(input.token,path),scope:randomUUID()}
        message='Pasta do Dropbox verificada.'
      }
      return reply({connected:true,message},200,credentialCookie(request,input.provider,value,key))
    }
    if (input.action==='check' && input.provider==='openai') {
      if (!openai) return reply({error:'Cadastre a chave da OpenAI neste navegador.'},409)
      return reply({connected:true,message:await checkProvider('openai',openai)})
    }
    if (!dropbox) return reply({error:'Cadastre o Dropbox na engrenagem.'},409)
    const result=await browseAuthorized(key,'browser:'+dropbox.scope,dropbox,input)
    return result instanceof Response ? result : reply(result)
  } catch (error) {
    if (error instanceof IntegrationError) return reply({error:error.message},422)
    if (error instanceof DropboxError) return reply({error:error.message},error.status)
    if (error.status===401) return reply({error:'Token do Dropbox expirado ou inválido. Cadastre um novo token.'},401)
    if (error.status===409) return reply({error:'A pasta ou o item está indisponível. Confira o caminho e as permissões.'},409)
    return reply({error:'Não foi possível verificar a integração. Confira o acesso e tente novamente.'},502)
  }
}
