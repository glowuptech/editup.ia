// Cloud planning only, from already supplied transcript candidates. No media
// upload, filesystem access, timeline mutation, rendering or tool execution.
import {createRoleRouter,resolveRole,ProviderError} from './providers/router.mjs'
import {planFromBrief} from './director.mjs'
import {validateManifest,TIMEBASE} from './manifest.mjs'

const allowedProviders=new Set(['openai','anthropic'])
export class CloudDirectorError extends Error {
  constructor(code,message,status=400,{requestId=null,provider=null,retryable=false}={}){
    super(message);this.name='CloudDirectorError';this.code=code;this.status=status
    this.requestId=requestId;this.provider=provider;this.retryable=retryable
  }
}
const configurationError=()=>new CloudDirectorError('invalid_config','O modelo do diretor não está corretamente configurado no servidor.',503)
const badInput=()=>new CloudDirectorError('invalid_candidates','Briefing, manifesto ou transcrições de candidatos inválidos.')
const invalidSelection=()=>new CloudDirectorError('bad_output','A seleção da IA não atende aos candidatos ou à duração solicitada.',502)

/** Public-safe metadata for consent UI. Never return keys or raw env data. */
export function describeCloudDirector(env=process.env){
  let model,provider
  try{({model,provider}=resolveRole('director',env))}
  catch{throw configurationError()}
  if(!allowedProviders.has(provider))throw configurationError()
  return {provider,model,requiresPaidConsent:true,transmittedData:['briefing','transcrições','IDs opacos','tempos dos candidatos']}
}

function domainContext({brief,manifest,segments,maxDurationTicks}){
  let m
  try{m=validateManifest(manifest)}catch{throw badInput()}
  if(typeof brief!=='string'||!brief.trim()||brief.length>4000||
    !Number.isSafeInteger(maxDurationTicks)||maxDurationTicks<TIMEBASE/m.format.fps||maxDurationTicks>600*TIMEBASE||
    !Array.isArray(segments)||segments.length!==m.cuts.length)throw badInput()
  const expected=new Set(m.cuts.map(c=>c.id)),textById=new Map()
  for(const s of segments){
    if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).some(k=>!['id','text'].includes(k))||
      !expected.has(s.id)||textById.has(s.id)||typeof s.text!=='string'||!s.text.trim()||s.text.length>2000)throw badInput()
    textById.set(s.id,s.text)
  }
  if(!m.cuts.some(c=>c.outTick-c.inTick<=maxDurationTicks))throw badInput()
  // Minimize identifiers and metadata: only ordinal aliases are sent to the
  // model. The local manifest remains canonical and immutable.
  const assetAliases=new Map(m.assets.map((asset,i)=>[asset.id,'source-'+(i+1)]))
  const aliases=new Map(m.cuts.map((cut,i)=>['candidate-'+(i+1),cut]))
  const redactedManifest=validateManifest({...m,projectId:'cloud-director',
    assets:m.assets.map((asset,i)=>({id:assetAliases.get(asset.id),path:'source-'+(i+1)+'.mp4'})),
    cuts:[...aliases].map(([alias,cut])=>({id:alias,assetId:assetAliases.get(cut.assetId),inTick:cut.inTick,outTick:cut.outTick}))})
  const redactedSegments=[...aliases].map(([alias,cut])=>({id:alias,text:textById.get(cut.id)}))
  return {m,aliases,redactedManifest,redactedSegments}
}

function sanitizedProviderError(error){
  const statuses={key_missing:503,auth:503,model_unavailable:503,rate_limit:429,timeout:504,cancelled:499,
    budget_exceeded:413,invalid_config:503,invalid_schema:500,paid_disabled:403}
  const messages={
    key_missing:'Configure a chave de inferência do provedor selecionado no servidor.',
    auth:'O provedor recusou a credencial ou a permissão do servidor.',
    model_unavailable:'O modelo configurado não está disponível nesta conta.',
    rate_limit:'O provedor limitou temporariamente o uso; tente novamente manualmente.',
    timeout:'O prazo do diretor na nuvem se esgotou.',
    cancelled:'Planejamento cancelado.',
    budget_exceeded:'O planejamento excede os limites de entrada ou saída configurados.',
    paid_disabled:'A chamada paga não foi autorizada.',
  }
  return new CloudDirectorError(error.code,messages[error.code]??'O diretor na nuvem falhou sem alterar o projeto.',
    statuses[error.code]??502,{requestId:error.requestId,provider:error.provider,retryable:['timeout','rate_limit'].includes(error.code)})
}

/**
 * Explicit permission for this one paid call and for the exact server-selected provider.
 * Do not take a model ID, API key or upstream URL from an HTTP request body.
 */
export async function planCloudDirector({brief,manifest,segments,maxDurationTicks,allowPaid=false,
  provider,env=process.env,fetchImpl=globalThis.fetch,signal}={}){
  if(allowPaid!==true)throw new CloudDirectorError('paid_disabled','Autorize explicitamente a chamada paga do diretor.',403)
  if(!allowedProviders.has(provider))throw new CloudDirectorError('provider_consent_required','Confirme o provedor que receberá a transcrição.',403)
  const config=describeCloudDirector(env)
  if(provider!==config.provider)throw new CloudDirectorError('provider_mismatch','O provedor configurado mudou; confirme novamente antes de enviar dados.',409)
  if(signal?.aborted)throw new CloudDirectorError('cancelled','Planejamento cancelado antes do envio.',499,{provider})
  if(provider==='openai'&&env.OPENAI_API_KEY?.trim().startsWith('sk-ant-'))
    throw new CloudDirectorError('key_mismatch','Configure uma chave OpenAI própria, não uma chave Anthropic.',503,{provider})
  const {m,aliases,redactedManifest,redactedSegments}=domainContext({brief,manifest,segments,maxDurationTicks})
  // Lock selection to the exact resolved server model for this call, so an env
  // change mid-flight cannot redirect transcript data to another provider.
  const router=createRoleRouter({env:{EDITUP_AI_DIRECTOR_MODEL:config.model,
    ...(provider==='openai'?{OPENAI_API_KEY:env.OPENAI_API_KEY}:{ANTHROPIC_API_KEY:env.ANTHROPIC_API_KEY})},
    fetchImpl,allowPaid:true,maxCalls:1,maxTotalOutputTokens:4096,maxTotalInputBytes:512*1024,
    timeoutMs:60000,maxResponseBytes:512*1024})
  let planned
  try{planned=await planFromBrief({brief,manifest:redactedManifest,segments:redactedSegments,maxDurationTicks,router,signal})}
  catch(error){
    if(error instanceof ProviderError)throw sanitizedProviderError(error)
    if(signal?.aborted)throw new CloudDirectorError('cancelled','Planejamento cancelado.',499,{provider})
    throw invalidSelection()
  }
  if(signal?.aborted)throw new CloudDirectorError('cancelled','Planejamento cancelado.',499,{provider})
  const chosen=planned.manifest.cuts.map(c=>{
    const original=aliases.get(c.id)
    if(!original)throw invalidSelection()
    return original
  })
  const canonical=validateManifest({...m,cuts:chosen})
  const {model,usage,requestId,ms}=planned.report
  return {manifest:canonical,report:{provider,model,usage,requestId,ms,selectedCutIds:chosen.map(c=>c.id),telemetry:router.snapshot(),
    limitations:['Planejamento baseado em transcrições fornecidas; mídias e qualidade audiovisual não foram verificadas na nuvem.']}}
}
