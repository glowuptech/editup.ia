// Única fonte da credencial: a variável de ambiente OPENAI_API_KEY do servidor.
// A chave nunca é enviada ao navegador, nunca é registrada em log e nunca vem da requisição.
import {OpenAIError, SETUP_HINT} from './errors.mjs'

const SHAPE = /^sk-[A-Za-z0-9_-]{20,}$/

/** Remove ruídos comuns ao colar a chave na Vercel: aspas, "Bearer ", quebras de linha e "\n" literal. */
export function normalizeKey(raw) {
  if (typeof raw !== 'string') return {state: 'missing'}
  let value = raw.trim()
  value = value.replace(/^(['"`])(.*)\1$/s, '$2').trim()
  value = value.replace(/^bearer\s+/i, '')
  value = value.replace(/(\\n|\\r)+$/g, '').trim()
  if (!value) return {state: 'missing'}
  if (/\s/.test(value)) return {state: 'malformed', reason: 'contém espaços ou quebras de linha no meio do valor'}
  if (/[^\x21-\x7e]/.test(value)) return {state: 'malformed', reason: 'contém caracteres que não são válidos em uma chave'}
  if (value.startsWith('sk-admin-')) return {state: 'malformed', reason: 'é uma chave de administração (sk-admin-), que não acessa modelos'}
  if (!value.startsWith('sk-')) return {state: 'malformed', reason: 'não começa com "sk-"'}
  if (!SHAPE.test(value)) return {state: 'malformed', reason: 'está curta ou truncada'}
  return {state: 'ok', key: value}
}

export function fingerprint(key) {
  return key ? `sk-…${key.slice(-4)}` : null
}

export function environmentName() {
  return process.env.VERCEL_ENV || process.env.NODE_ENV || 'development'
}

export function serverKeyInfo(env = process.env) {
  const result = normalizeKey(env.OPENAI_API_KEY)
  return {...result, fingerprint: fingerprint(result.key), environment: env.VERCEL_ENV || env.NODE_ENV || 'development'}
}

/** Retorna a chave do servidor ou lança um erro claro e acionável. */
export function requireServerKey() {
  const info = serverKeyInfo()
  if (info.state === 'ok') return info.key
  if (info.state === 'missing') {
    throw new OpenAIError({status: 503, code: 'key_missing', message: `A variável OPENAI_API_KEY não está definida neste ambiente (${info.environment}).${SETUP_HINT}`})
  }
  throw new OpenAIError({status: 503, code: 'key_malformed', message: `O valor de OPENAI_API_KEY ${info.reason}.${SETUP_HINT}`})
}
