// API Responses e transcrição de áudio, sobre o cliente único.
import {openaiRequest} from './client.mjs'
import {OpenAIError} from './errors.mjs'

import {DEFAULT_MODEL} from './model-config.mjs'
export {DEFAULT_MODEL}
export const TRANSCRIPTION_MODEL = 'whisper-1'

export function textModel(env = process.env) {
  const configured = env.EDITUP_OPENAI_MODEL?.trim()
  return configured && /^[A-Za-z0-9._:-]{2,60}$/.test(configured) ? configured : DEFAULT_MODEL
}

export function extractText(data) {
  const message = data?.output?.find(item => item.type === 'message')
  return message?.content?.find(part => part.type === 'output_text')?.text
}

const badOutput = (message, requestId) => new OpenAIError({status: 502, code: 'bad_output', message, requestId})

/**
 * Uma chamada à API Responses. Com `schema`, exige JSON estrito e devolve o objeto em `value`.
 * Com `requireText: false` devolve a resposta bruta (chamadas de ferramenta do agente).
 */
export async function createResponse({
  key, model = textModel(), instructions, input, schema, schemaName = 'editup_result',
  maxOutputTokens = 1000, timeoutMs = 30000, retries = 2, signal, label = 'responses', requireText = true, extra = {},
}) {
  const reasoning = model === 'gpt-6-luna' ? {effort: 'none'} : /^gpt-6(?:\.|-)/.test(model) ? {effort: 'low'} : undefined
  const body = {model, store: false, max_output_tokens: maxOutputTokens, ...(reasoning ? {reasoning} : {}), ...extra}
  if (instructions !== undefined) body.instructions = instructions
  if (input !== undefined) body.input = input
  if (schema) body.text = {format: {type: 'json_schema', name: schemaName, strict: true, schema}}
  const {data, requestId, ms} = await openaiRequest('/responses', {key, json: body, timeoutMs, retries, signal, label})
  if (data.status === 'incomplete') {
    throw badOutput('A resposta da IA foi cortada por exceder o limite. Tente com um trecho menor.', requestId)
  }
  if (data.status !== 'completed') throw badOutput('A IA não concluiu a resposta.', requestId)
  if (!requireText) return {raw: data, usage: data.usage, model: data.model ?? model, requestId, ms}
  const text = extractText(data)
  if (!text) {
    const refusal = data.output?.flatMap(item => item.content ?? []).find(part => part.type === 'refusal')
    throw badOutput(refusal ? 'A IA recusou este conteúdo.' : 'A IA não devolveu texto.', requestId)
  }
  if (!schema) return {text, usage: data.usage, model: data.model ?? model, requestId, ms}
  try {
    return {text, value: JSON.parse(text), usage: data.usage, model: data.model ?? model, requestId, ms}
  } catch {
    throw badOutput('A IA devolveu um JSON inválido.', requestId)
  }
}

/** Lista de modelos acessíveis para a chave. */
export async function listModels({key, signal, retries = 1}) {
  const {data} = await openaiRequest('/models', {key, method: 'GET', timeoutMs: 15000, retries, signal, label: 'models'})
  return Array.isArray(data.data) ? data.data.map(item => item.id) : []
}

/** Consulta gratuita de um modelo: confirma chave, projeto e acesso ao modelo sem gerar tokens. */
export async function retrieveModel({key, model = textModel(), signal, retries = 1}) {
  return openaiRequest('/models/' + encodeURIComponent(model), {key, method: 'GET', timeoutMs: 12000, retries, signal, label: 'model'})
}

/**
 * Transcrição com whisper-1 (único modelo com timestamps por palavra).
 * @param {{key: string, file: File | Blob, granularities?: ('segment'|'word')[], language?: string, signal?: AbortSignal}} options
 */
export async function transcribe({key, file, granularities = ['segment'], language, signal}) {
  const form = new FormData()
  form.set('file', file, 'fala.wav')
  form.set('model', TRANSCRIPTION_MODEL)
  form.set('response_format', 'verbose_json')
  for (const kind of granularities) form.append('timestamp_granularities[]', kind)
  if (language && language !== 'auto') form.set('language', language)
  const {data, requestId, ms} = await openaiRequest('/audio/transcriptions', {
    key, form, timeoutMs: 50000, retries: 1, signal, label: 'transcription',
  })
  return {
    language: data.language, duration: data.duration, text: data.text ?? '',
    segments: Array.isArray(data.segments) ? data.segments : [],
    words: Array.isArray(data.words) ? data.words : [],
    requestId, ms,
  }
}
