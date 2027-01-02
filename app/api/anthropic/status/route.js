import {z} from 'zod'
import {browserCredential, browserKey, credentialCookie, sameOrigin} from '../../../../lib/browser-integrations.mjs'
import {guardRequest, json} from '../../../../lib/openai/route.mjs'

export const runtime = 'nodejs'
export const maxDuration = 20

const validAnthropicKey = value => typeof value === 'string' && /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(value) && !value.startsWith('sk-ant-admin')
const operation = z.discriminatedUnion('action', [
  z.object({action:z.literal('save'),key:z.string().trim().min(27).max(512).regex(/^sk-ant-[A-Za-z0-9_-]{20,}$/).refine(value=>!value.startsWith('sk-ant-admin'))}).strict(),
  z.object({action:z.literal('reset')}).strict(),
])

async function probeKey(key, signal) {
  try {
    const response = await fetch('https://api.anthropic.com/v1/models?limit=1', {
      headers:{'x-api-key':key,'anthropic-version':'2023-06-01'},
      signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),cache:'no-store',redirect:'error',
    })
    if (!response.ok) return {ready:false,status:response.status,message:response.status===401||response.status===403?'A chave não foi autorizada pela Anthropic.':response.status===429?'Limite da Anthropic atingido; tente novamente.':'Não foi possível verificar a Anthropic (HTTP '+response.status+').'}
    return {ready:true,status:200,message:'Conexão com a Anthropic confirmada. O acesso a cada modelo ainda precisa ser validado.'}
  } catch {
    return {ready:false,status:502,message:'Não foi possível acessar a Anthropic. Verifique a rede e tente novamente.'}
  }
}

export async function GET(request) {
  const blocked = guardRequest(request, {bucket:'anthropic-status',limit:30})
  if (blocked) return blocked
  const personalKey = browserCredential(request,'anthropic')?.key
  const serverKey = process.env.ANTHROPIC_API_KEY?.trim()
  const key = validAnthropicKey(personalKey) ? personalKey : validAnthropicKey(serverKey) ? serverKey : null
  const source = validAnthropicKey(personalKey) ? 'panel' : validAnthropicKey(serverKey) ? 'server' : null
  const configured = Boolean(key)
  const canConfigure = Boolean(browserKey())
  if (!configured) return json({configured:false,checked:false,ready:false,source:null,canConfigure,message:canConfigure?'Adicione sua chave Anthropic abaixo.':'O armazenamento seguro de chaves pessoais não está disponível neste ambiente.'})
  if (!new URL(request.url).searchParams.has('probe')) return json({configured:true,checked:false,ready:false,source,canConfigure,message:'Chave configurada; teste a conexão.'})
  const result = await probeKey(key,request.signal)
  return json({configured:true,checked:true,...result,source,canConfigure})
}

export async function POST(request) {
  const blocked = guardRequest(request, {bucket:'anthropic-config',limit:8})
  if (blocked) return blocked
  if (!sameOrigin(request)) return json({error:'Origem não autorizada.'},403)
  const input = operation.safeParse(await request.json().catch(()=>null))
  if (!input.success) return json({error:'Informe uma chave Anthropic válida ou uma operação de remoção.'},400)
  if (input.data.action === 'reset') {
    const response = json({removed:true,message:'Chave pessoal removida deste navegador.'})
    response.headers.set('Set-Cookie',credentialCookie(request,'anthropic',null))
    return response
  }
  const encryptionKey = browserKey()
  if (!encryptionKey) return json({error:'O armazenamento seguro de chaves pessoais não está disponível neste ambiente.'},503)
  const checked = await probeKey(input.data.key,request.signal)
  if (!checked.ready) return json({error:checked.message},checked.status===429?429:checked.status===502?502:422)
  const response = json({configured:true,checked:true,ready:true,source:'panel',canConfigure:true,message:'Conexão com a Anthropic confirmada. A chave foi salva neste navegador.'})
  response.headers.set('Set-Cookie',credentialCookie(request,'anthropic',{key:input.data.key},encryptionKey))
  return response
}
