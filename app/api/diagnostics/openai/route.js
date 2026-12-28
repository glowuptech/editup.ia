import {resolveOpenAIKey,OpenAIAccessError,serverKey,serverKeyMode} from '../../../../lib/openai-access.mjs'
import {openAIFailure} from '../../../../lib/openai-errors.mjs'
import {browserKey} from '../../../../lib/browser-integrations.mjs'
import {DEFAULT_MODEL} from '../../../../lib/agent/tools.mjs'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const model=()=>process.env.EDITUP_OPENAI_MODEL || DEFAULT_MODEL

function keyShape(value) {
  if (!value) return null
  if (/^sk-proj-/.test(value)) return 'projeto (sk-proj)'
  if (/^sk-svcacct-/.test(value)) return 'conta de serviço (sk-svcacct)'
  if (/^sk-admin-/.test(value)) return 'administrativa (sk-admin) — não serve para o editor'
  if (/^sk-/.test(value)) return 'legada (sk-)'
  return 'formato inesperado'
}

function configuration() {
  const value=serverKey()
  const raw=process.env.OPENAI_API_KEY
  return {
    environment:process.env.VERCEL_ENV || process.env.NODE_ENV || 'desconhecido',
    serverKeyPresent:!!value,
    serverKeyShape:keyShape(value),
    serverKeyHasWhitespace:!!raw && raw!==raw.trim(),
    serverAccess:serverKeyMode(),
    browserCookiesReady:!!browserKey(),
    model:model()
  }
}

function advice(config) {
  const notes=[]
  if (!config.serverKeyPresent) notes.push('OPENAI_API_KEY não existe neste ambiente (%s). Cadastre a variável na Vercel para Production, Preview e Development e faça um novo deploy.'.replace('%s',config.environment))
  if (config.serverKeyHasWhitespace) notes.push('OPENAI_API_KEY tem espaço ou quebra de linha nas pontas. O valor é aparado automaticamente, mas convém recadastrar.')
  if (config.serverKeyShape?.includes('administrativa')) notes.push('OPENAI_API_KEY é uma chave administrativa. Use uma chave de API de projeto.')
  if (config.serverKeyPresent && config.serverAccess==='admin') notes.push('EDITUP_OPENAI_SERVER_ACCESS=admin: a chave do servidor só vale para contas administradoras com login Supabase.')
  return notes
}

export async function GET() {
  const config=configuration()
  return reply({config,notes:advice(config)})
}

async function probe(id,label,key,path,init,context) {
  const started=Date.now()
  try {
    const response=await fetch('https://api.openai.com/v1/'+path,{
      ...init,signal:AbortSignal.timeout(20000),redirect:'error',cache:'no-store',
      headers:{Authorization:'Bearer '+key,...init?.headers}
    })
    const ms=Date.now()-started
    if (response.ok) return {id,label,ok:true,ms,detail:'Respondeu normalmente.'}
    const failure=await openAIFailure(response,context)
    return {id,label,ok:false,ms,category:failure.category,code:failure.body.code,requestId:failure.body.requestId,detail:failure.body.error}
  } catch (error) {
    const timeout=error?.name==='TimeoutError' || error?.name==='AbortError'
    return {id,label,ok:false,ms:Date.now()-started,category:timeout?'timeout':'network',
      detail:timeout?'A OpenAI não respondeu em 20 segundos.':'Não foi possível alcançar api.openai.com a partir do servidor.'}
  }
}

export async function POST(request) {
  const config=configuration()
  const notes=advice(config)
  let resolved
  try {
    resolved=await resolveOpenAIKey(request)
  } catch (error) {
    if (error instanceof OpenAIAccessError) {
      return reply({ok:false,config,notes,source:null,checks:[{id:'credential',label:'Chave disponível para esta requisição',ok:false,category:'no_credential',detail:error.message}]},200)
    }
    throw error
  }
  const checks=[{id:'credential',label:'Chave disponível para esta requisição',ok:true,detail:{browser:'Chave cadastrada neste navegador.',server:'OPENAI_API_KEY do servidor.',admin:'Chave de administração (Supabase).'}[resolved.source]}]
  checks.push(await probe('auth','Autenticação na OpenAI',resolved.key,'models',{method:'GET'},'diagnostics/models'))
  if (checks[1].ok) {
    checks.push(await probe('model',`Modelo ${config.model} (API Responses)`,resolved.key,'responses',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model:config.model,store:false,max_output_tokens:16,input:'Responda apenas: ok'})
    },'diagnostics/responses'))
  }
  return reply({ok:checks.every(check=>check.ok),config,notes,source:resolved.source,checks})
}
