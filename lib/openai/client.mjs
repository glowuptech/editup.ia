// Único ponto que fala com api.openai.com: autenticação, tempo limite, tentativas e erros tipados.
import {randomUUID} from 'node:crypto'
import {OpenAIError, classifyUpstream} from './errors.mjs'

export const API_BASE = 'https://api.openai.com/v1'

const backoff = attempt => 400 * 2 ** attempt + Math.floor(Math.random() * 200)

function retryAfter(response) {
  const seconds = Number(response.headers.get('retry-after'))
  return Number.isFinite(seconds) && seconds > 0 && seconds <= 3 ? seconds * 1000 : undefined
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {clearTimeout(timer); reject(signal.reason)}, {once: true})
  })
}

function logFailure(entry) {
  console.warn('[openai]', JSON.stringify(entry))
}

/**
 * @param {string} path caminho depois de /v1, por exemplo "/responses"
 * @param {{key: string, method?: string, json?: unknown, form?: FormData, timeoutMs?: number, retries?: number, signal?: AbortSignal, label?: string, fetchImpl?: typeof fetch}} options
 * @returns {Promise<{data: any, requestId?: string, ms: number}>}
 */
export async function openaiRequest(path, {key, method = 'POST', json, form, timeoutMs = 30000, retries = 2, signal, label = path, fetchImpl}) {
  const send = fetchImpl ?? globalThis.fetch
  const clientRequestId = randomUUID()
  const started = Date.now()
  let lastError
  for (let attempt = 0; attempt <= retries; attempt++) {
    const timeout = AbortSignal.timeout(timeoutMs)
    const combined = signal ? AbortSignal.any([timeout, signal]) : timeout
    let response
    try {
      response = await send(API_BASE + path, {
        method, redirect: 'error', cache: 'no-store', signal: combined,
        headers: {
          Authorization: 'Bearer ' + key,
          'X-Client-Request-Id': clientRequestId,
          ...(json !== undefined ? {'Content-Type': 'application/json'} : {}),
        },
        body: json !== undefined ? JSON.stringify(json) : form,
      })
    } catch (cause) {
      if (signal?.aborted) throw cause
      lastError = timeout.aborted
        ? new OpenAIError({status: 504, code: 'timeout', retryable: true, message: 'A OpenAI demorou demais para responder.'})
        : new OpenAIError({status: 502, code: 'network', retryable: true, message: 'O servidor não conseguiu alcançar a OpenAI. Verifique a conexão de saída e tente novamente.'})
      logFailure({label, attempt, code: lastError.code, cause: cause?.name})
      if (attempt < retries) {await sleep(backoff(attempt), signal); continue}
      throw lastError
    }
    const requestId = response.headers.get('x-request-id') ?? undefined
    if (response.ok) {
      const data = await response.json().catch(() => null)
      if (data === null) throw new OpenAIError({status: 502, code: 'bad_output', requestId, message: 'A OpenAI devolveu uma resposta ilegível.'})
      return {data, requestId, ms: Date.now() - started}
    }
    const error = classifyUpstream(response.status, await response.json().catch(() => null), requestId)
    logFailure({label, attempt, status: response.status, code: error.code, requestId})
    lastError = error
    if (error.retryable && attempt < retries) {await sleep(retryAfter(response) ?? backoff(attempt), signal); continue}
    throw error
  }
  throw lastError
}
