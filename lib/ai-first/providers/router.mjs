// Server-side, per-job inference router. No implicit retries, fallback or tool execution.
import {Buffer} from 'node:buffer'
import {checkSchema, parseStructuredOutput, providerSchema} from './schema.mjs'

// Model identifiers checked against the vendors' model documentation on 2027-01-02:
// https://developers.openai.com/api/docs/models/gpt-6-luna
// https://developers.openai.com/api/docs/models/gpt-6.2-sol
// https://developers.openai.com/api/docs/models/gpt-6.1-terra
// https://platform.claude.com/docs/en/models/sonnet-5-6/migration-guide
export const DEFAULT_ROLE_MODELS = Object.freeze({
  director: 'gpt-6.2-sol',
  executor: 'gpt-6-luna',
  motion: 'claude-sonnet-5-6',
  reviewer: 'gpt-6.1-terra',
  vision: 'gpt-6.1-terra',
})
export const ROLES = Object.freeze(Object.keys(DEFAULT_ROLE_MODELS))
const ALIASES = Object.freeze({planner:'director',coder:'motion'})
const own = (o, k) => Object.hasOwn(o,k)
const MODEL_ID = /^[A-Za-z0-9._:-]{2,128}$/
const IMAGE_TYPES = new Set(['image/jpeg','image/png','image/webp','image/gif'])
const OPENAI_URL = 'https://api.openai.com/v1/responses'
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'

export class ProviderError extends Error {
  constructor(code, message, meta = {}) {
    super(message)
    this.name = 'ProviderError'
    this.code = code
    this.provider = meta.provider ?? null
    this.model = meta.model ?? null
    this.status = meta.status ?? null
    this.requestId = meta.requestId ?? null
  }
}

function getRole(role) {
  const resolved = own(ALIASES,role) ? ALIASES[role] : role
  if (!own(DEFAULT_ROLE_MODELS,resolved)) throw new ProviderError('invalid_role','Papel de IA não reconhecido.')
  return resolved
}

function getProvider(model) {
  if (/^(gpt-|o\d|chatgpt-)/.test(model)) return 'openai'
  if (/^claude-/.test(model)) return 'anthropic'
  throw new ProviderError('invalid_model','Use um identificador de modelo OpenAI ou Anthropic.')
}

export function resolveRole(role, env = process.env) {
  const canonicalRole = getRole(role)
  const fallback = DEFAULT_ROLE_MODELS[canonicalRole]
  const override = String(env['EDITUP_AI_' + canonicalRole.toUpperCase() + '_MODEL'] ?? '').trim()
    || (getProvider(fallback) === 'openai' ? String(env.EDITUP_OPENAI_MODEL ?? '').trim() : '')
  const model = override || fallback
  if (!MODEL_ID.test(model)) throw new ProviderError('invalid_model','Identificador de modelo inválido.')
  const provider = getProvider(model)
  return {role:canonicalRole,provider,model}
}

function getKey(provider,env) {
  const key = (provider === 'openai' ? env.OPENAI_API_KEY : env.ANTHROPIC_API_KEY)?.trim()
  const valid = provider === 'openai' ? /^sk-[A-Za-z0-9_-]{20,}$/ : /^sk-ant-[A-Za-z0-9_-]{20,}$/
  // Administrative credentials are never used for inference.
  if (!key || !valid.test(key) || key.startsWith('sk-admin-') || key.startsWith('sk-ant-admin')) {
    throw new ProviderError('key_missing','Chave de inferência ausente ou inválida para o provedor escolhido.',{provider})
  }
  return key
}

function range(value,min,max,name) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new ProviderError('invalid_config','Limite inválido: '+name)
  return value
}
const safeId = id => typeof id === 'string' && /^[A-Za-z0-9_.:-]{1,256}$/.test(id) ? id : null
const uint = value => Number.isSafeInteger(value) && value >= 0

function normalizeInput(input) {
  const contents = typeof input === 'string' ? [{type:'text',text:input}] : input
  if (!Array.isArray(contents) || contents.length < 1 || contents.length > 32) throw new ProviderError('invalid_input','Forneça texto ou até 32 blocos de texto/imagem.')
  return contents.map(part => {
    if (part?.type === 'text' && typeof part.text === 'string' && part.text.trim()) return {type:'text',text:part.text}
    if (part?.type === 'image' && IMAGE_TYPES.has(part.mediaType) && typeof part.data === 'string') {
      // Only explicit local image samples encoded by the caller; no fetching URLs.
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(part.data) || part.data.length % 4 !== 0 || part.data.length > 8*1024*1024) throw new ProviderError('invalid_input','Imagem em base64 inválida ou maior que o limite.')
      return {type:'image',mediaType:part.mediaType,data:part.data}
    }
    throw new ProviderError('invalid_input','Bloco de conteúdo inválido (áudio/vídeo/URLs não aceitos).')
  })
}

function buildRequest(selection, key, instructions, contents, schema, schemaName, maxOutputTokens) {
  if (selection.provider === 'openai') {
    const input = contents.map(p => p.type === 'text' ? {type:'input_text',text:p.text}
      : {type:'input_image',image_url:'data:'+p.mediaType+';base64,'+p.data,detail:'auto'})
    const body = {model:selection.model,store:false,max_output_tokens:maxOutputTokens,
      input:[{role:'user',content:input}],text:{format:{type:'json_schema',name:schemaName,strict:true,schema}}}
    if (instructions) body.instructions = instructions
    if (selection.model === 'gpt-6-luna') body.reasoning = {effort:'none'}
    else if (/^gpt-6(?:\.|-)/.test(selection.model)) body.reasoning = {effort:'low'}
    return {url:OPENAI_URL,headers:{'Authorization':'Bearer '+key,'Content-Type':'application/json'},body}
  }
  const content = contents.map(p => p.type === 'text' ? {type:'text',text:p.text}
    : {type:'image',source:{type:'base64',media_type:p.mediaType,data:p.data}})
  const body = {model:selection.model,max_tokens:maxOutputTokens,messages:[{role:'user',content}],output_config:{format:{type:'json_schema',schema}}}
  if (instructions) body.system = instructions
  return {url:ANTHROPIC_URL,headers:{'x-api-key':key,'anthropic-version':'2023-06-01','Content-Type':'application/json'},body}
}

function normalizeUsage(provider, data) {
  const u = data?.usage
  if (!uint(u?.input_tokens) || !uint(u?.output_tokens)) return null
  if (provider === 'openai') {
    const cached = u.input_tokens_details?.cached_tokens ?? 0
    if (!uint(cached) || cached > u.input_tokens) return null
    return {inputTokens:u.input_tokens,outputTokens:u.output_tokens,cachedInputTokens:cached,cacheWriteInputTokens:0}
  }
  const read = u.cache_read_input_tokens ?? 0
  const write = u.cache_creation_input_tokens ?? 0
  if (!uint(read) || !uint(write) || !uint(u.input_tokens+read+write)) return null
  return {inputTokens:u.input_tokens+read+write,outputTokens:u.output_tokens,cachedInputTokens:read,cacheWriteInputTokens:write}
}

function extractText(provider,data,meta) {
  if (provider === 'openai') {
    if (data?.status !== 'completed') throw new ProviderError('incomplete','Resposta OpenAI não foi concluída.',meta)
    const messages = (Array.isArray(data.output) ? data.output : []).filter(i=>i?.type==='message')
    const blocks = messages.flatMap(m=>Array.isArray(m.content)?m.content:[])
    if (blocks.some(p=>p?.type==='refusal')) throw new ProviderError('refusal','O modelo recusou a solicitação.',meta)
    const text = blocks.filter(p=>p?.type==='output_text' && typeof p.text==='string').map(p=>p.text).join('')
    if (text) return text
  } else {
    if (data?.stop_reason !== 'end_turn') throw new ProviderError(data?.stop_reason === 'refusal'?'refusal':'incomplete','Resposta Anthropic não foi concluída.',meta)
    const text = (Array.isArray(data.content) ? data.content : []).filter(p=>p?.type==='text' && typeof p.text==='string').map(p=>p.text).join('')
    if (text) return text
  }
  throw new ProviderError('empty_output','A resposta não contém texto estruturado.',meta)
}

async function readJSON(response,maxBytes,signal) {
  // Bound even an unknown-length or chunked response; do not retain provider error bodies.
  const reader = response.body?.getReader()
  if (!reader) throw new ProviderError('bad_response','Resposta do provedor vazia.')
  const chunks = []
  let size = 0
  try {
    while (true) {
      signal.throwIfAborted()
      const {done,value} = await reader.read()
      if (done) break
      size += value.byteLength
      if (size>maxBytes) throw new ProviderError('bad_response','Resposta do provedor ultrapassa o limite.')
      chunks.push(Buffer.from(value))
    }
  } catch (error) {
    // Cancelling is best-effort; never postpone a typed error for stream cleanup.
    Promise.resolve(reader.cancel()).catch(()=>{})
    throw error
  } finally { reader.releaseLock() }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new ProviderError('bad_response','O provedor retornou uma resposta inválida.') }
}

function errorCode(status) {
  if (status===401 || status===403) return 'auth'
  if (status===429) return 'rate_limit'
  if (status===404) return 'model_unavailable'
  if (status===400 || status===422) return 'bad_request'
  return 'http_error'
}

/**
 * A router instance owns one operation/job budget. Instantiate once and share
 * across workers. allowPaid is false by default; explicit opt-in is required.
 * Input limit is serialized HTTP-body bytes, not a guaranteed monetary limit.
 * Output budget conservatively charges full reservation for calls without usage.
 */
export function createRoleRouter({
  env = process.env,fetchImpl = globalThis.fetch,allowPaid = false,
  maxCalls = 8,maxTotalOutputTokens = 16000,maxTotalInputBytes = 16*1024*1024,
  timeoutMs = 60000,maxResponseBytes = 2*1024*1024,
} = {}) {
  range(maxCalls,1,100,'maxCalls')
  range(maxTotalOutputTokens,16,1000000,'maxTotalOutputTokens')
  range(maxTotalInputBytes,1024,128*1024*1024,'maxTotalInputBytes')
  range(timeoutMs,50,120000,'timeoutMs')
  range(maxResponseBytes,1024,16*1024*1024,'maxResponseBytes')
  if (typeof fetchImpl !== 'function') throw new ProviderError('invalid_config','fetch indisponível.')
  const keys=['OPENAI_API_KEY','ANTHROPIC_API_KEY','EDITUP_OPENAI_MODEL',...ROLES.map(role=>'EDITUP_AI_'+role.toUpperCase()+'_MODEL')]
  const config=Object.fromEntries(keys.map(key=>[key,env[key]]))
  let calls=0, reserved=0, sentBytes=0, usageInput=0, usageOutput=0, usageCached=0, usageCacheWrite=0
  const journal=[]
  const snapshot = () => ({calls,maxCalls,inputBytes:sentBytes,maxTotalInputBytes,reservedOutputTokens:reserved,maxTotalOutputTokens,
    usage:{inputTokens:usageInput,outputTokens:usageOutput,cachedInputTokens:usageCached,cacheWriteInputTokens:usageCacheWrite},
    journal:journal.map(entry=>({...entry,usage:entry.usage?{...entry.usage}:null}))})
  const resolve = role => resolveRole(role,config)

  async function run({role,instructions = '',input,schema,schemaName = 'editup_result',maxOutputTokens = 2048,signal} = {}) {
    if (allowPaid !== true) throw new ProviderError('paid_disabled','Chamadas pagas não autorizadas para esta execução.')
    const selection=resolve(role)
    const key=getKey(selection.provider,config)
    range(maxOutputTokens,16,128000,'maxOutputTokens')
    if (typeof instructions !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(schemaName)) throw new ProviderError('invalid_input','Instruções ou nome do schema inválidos.')
    if (signal?.aborted) throw new ProviderError('cancelled','Execução cancelada antes do envio.',selection)
    // Clone schema so caller cannot alter validation while a request is in flight.
    let safeSchema
    try { checkSchema(schema); safeSchema=structuredClone(schema); checkSchema(safeSchema) }
    catch { throw new ProviderError('invalid_schema','Schema inválido ou fora do subconjunto suportado.',selection) }
    const request=buildRequest(selection,key,instructions,normalizeInput(input),providerSchema(safeSchema),schemaName,maxOutputTokens)
    const body=JSON.stringify(request.body)
    const bytes=Buffer.byteLength(body)
    if (calls >= maxCalls || reserved+maxOutputTokens > maxTotalOutputTokens || sentBytes+bytes > maxTotalInputBytes) {
      throw new ProviderError('budget_exceeded','Orçamento do job excedido antes de enviar uma nova chamada.',selection)
    }
    // Synchronous reservation is checked before first await so parallel calls cannot race it.
    calls++; reserved += maxOutputTokens; sentBytes += bytes
    const entry={...selection,reportedModel:null,seq:calls,requestId:null,status:'pending',ms:0,usage:null}
    journal.push(entry)
    const start=Date.now()
    const timer=AbortSignal.timeout(timeoutMs)
    const combined=signal ? AbortSignal.any([signal,timer]) : timer
    try {
      const response=await fetchImpl(request.url,{method:'POST',headers:request.headers,body,signal:combined,redirect:'error'})
      combined.throwIfAborted()
      entry.requestId=safeId(response.headers.get('x-request-id') ?? response.headers.get('request-id'))
      const meta={...selection,status:response.status,requestId:entry.requestId}
      if (!response.ok) {
        Promise.resolve(response.body?.cancel()).catch(()=>{})
        throw new ProviderError(errorCode(response.status),'O provedor recusou a chamada (HTTP '+response.status+').',meta)
      }
      const data=await readJSON(response,maxResponseBytes,combined)
      combined.throwIfAborted()
      // Providers may report a dated snapshot for an alias. Keep both identifiers.
      if (typeof data?.model==='string' && MODEL_ID.test(data.model)) {
        try {
          if (getProvider(data.model)===selection.provider) entry.reportedModel=data.model
        } catch { /* An unknown/untrusted name is not journaled. */ }
      }
      const usage=normalizeUsage(selection.provider,data)
      if (!usage) throw new ProviderError('bad_usage','O provedor não informou uso válido; reserva mantida.',meta)
      entry.usage=usage
      reserved += usage.outputTokens-maxOutputTokens
      usageOutput+=usage.outputTokens;usageInput+=usage.inputTokens;usageCached+=usage.cachedInputTokens;usageCacheWrite+=usage.cacheWriteInputTokens
      if (usage.outputTokens>maxOutputTokens) throw new ProviderError('budget_exceeded','O uso informado pelo provedor excedeu o limite da chamada.',meta)
      const text=extractText(selection.provider,data,meta)
      let value
      try { value=parseStructuredOutput(text,safeSchema) }
      catch { throw new ProviderError('bad_output','A resposta da IA não passou na validação JSON local.',meta) }
      entry.status='ok'
      entry.ms=Date.now()-start
      return {value,text,role:selection.role,provider:selection.provider,model:selection.model,reportedModel:entry.reportedModel,usage:{...usage},requestId:entry.requestId,ms:entry.ms}
    } catch (error) {
      const known=error instanceof ProviderError ? error : new ProviderError(
        signal?.aborted?'cancelled':timer.aborted?'timeout':'network',signal?.aborted?'Execução cancelada.':timer.aborted?'Tempo limite excedido.':'Falha de comunicação com o provedor.',{...selection,requestId:entry.requestId})
      entry.status=known.code
      throw known
    } finally { entry.ms=Date.now()-start }
  }
  return {resolve,run,snapshot}
}
