// Envoltório comum das rotas que usam a OpenAI: origem, limite de uso, chave do servidor e erros.
import {ZodError} from 'zod'
import {OpenAIError} from './errors.mjs'
import {requireServerKey} from './key.mjs'

export const json = (data, status = 200) =>
  Response.json(data, {status, headers: {'Cache-Control': 'private, no-store'}})

/** Aceita apenas requisições feitas pelo próprio site (mesma origem), nunca de outros sites. */
export function isSameSite(request) {
  const url = new URL(request.url)
  const hosts = new Set([url.host, request.headers.get('host'), request.headers.get('x-forwarded-host')].filter(Boolean))
  const origin = request.headers.get('origin')
  if (origin) {
    try {return hosts.has(new URL(origin).host)} catch {return false}
  }
  const site = request.headers.get('sec-fetch-site')
  if (site) return site === 'same-origin' || site === 'none'
  return request.headers.has('referer') ? hosts.has(new URL(request.headers.get('referer')).host) : false
}

// Limite por instância (melhor esforço): contém abuso sem depender de serviço externo.
const hits = new Map()
export function overLimit(request, bucket, limit, windowMs = 60000, now = Date.now()) {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0].trim()
  const id = bucket + ':' + (forwarded || request.headers.get('x-real-ip') || 'local')
  const recent = (hits.get(id) ?? []).filter(time => now - time < windowMs)
  recent.push(now)
  hits.set(id, recent)
  if (hits.size > 5000) for (const [name, times] of hits) if (now - times.at(-1) > windowMs) hits.delete(name)
  return recent.length > limit
}

export function resetLimits() {
  hits.clear()
}

export function errorResponse(error, label = 'openai') {
  if (error instanceof OpenAIError) return json(error.toJSON(), error.status)
  if (error instanceof ZodError) {
    return json({error: 'A resposta da IA veio em formato inesperado. Tente novamente.', code: 'bad_output', retryable: true}, 502)
  }
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return json({error: 'A operação excedeu o tempo de resposta.', code: 'timeout', retryable: true}, 504)
  }
  console.error('[openai] erro inesperado', JSON.stringify({label, name: error?.name, message: String(error?.message).slice(0, 160)}))
  return json({error: 'Erro interno ao falar com a IA.', code: 'internal'}, 500)
}

/** Verifica origem e limite de uso. Devolve uma Response de bloqueio ou null. */
export function guardRequest(request, {bucket, limit = 30}) {
  if (!isSameSite(request)) return json({error: 'Origem não autorizada.', code: 'forbidden_origin'}, 403)
  if (overLimit(request, bucket, limit)) {
    return json({error: 'Muitas requisições em pouco tempo. Aguarde um minuto.', code: 'rate_limited', retryable: true}, 429)
  }
  return null
}

/**
 * @param {{bucket: string, limit?: number, needsKey?: boolean}} options
 * @param {(ctx: {request: Request, key: string, signal: AbortSignal}) => Promise<Response>} handler
 */
export function openaiRoute({bucket, limit = 30, needsKey = true}, handler) {
  return async function route(request) {
    const blocked = guardRequest(request, {bucket, limit})
    if (blocked) return blocked
    try {
      const key = needsKey ? requireServerKey() : null
      return await handler({request, key, signal: request.signal})
    } catch (error) {
      return errorResponse(error, bucket)
    }
  }
}
