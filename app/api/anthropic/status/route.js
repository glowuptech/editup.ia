import {guardRequest, json} from '../../../../lib/openai/route.mjs'

export const runtime = 'nodejs'
export const maxDuration = 20

export async function GET(request) {
  const blocked = guardRequest(request, {bucket:'anthropic-status',limit:30})
  if (blocked) return blocked
  const key = process.env.ANTHROPIC_API_KEY?.trim()
  const configured = Boolean(key && /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key) && !key.startsWith('sk-ant-admin'))
  if (!configured) return json({configured:false,checked:false,ready:false,message:'Configure ANTHROPIC_API_KEY no servidor.'})
  if (!new URL(request.url).searchParams.has('probe')) return json({configured:true,checked:false,ready:false,message:'Chave configurada; teste a conexão.'})
  try {
    const response = await fetch('https://api.anthropic.com/v1/models?limit=1', {
      headers:{'x-api-key':key,'anthropic-version':'2023-06-01'},
      signal:AbortSignal.any([request.signal,AbortSignal.timeout(12000)]),cache:'no-store',redirect:'error',
    })
    if (!response.ok) return json({configured:true,checked:true,ready:false,message:response.status===401||response.status===403?'A chave não foi autorizada pela Anthropic.':response.status===429?'Limite da Anthropic atingido; tente novamente.':'Não foi possível verificar a Anthropic (HTTP '+response.status+').'})
    return json({configured:true,checked:true,ready:true,message:'Conexão com a Anthropic confirmada. O acesso a cada modelo ainda precisa ser validado.'})
  } catch {
    return json({configured:true,checked:true,ready:false,message:'Não foi possível acessar a Anthropic. Verifique a rede e tente novamente.'})
  }
}
