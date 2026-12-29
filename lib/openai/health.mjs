// Validação da conexão: leve (sem custo) para o botão e completa para o diagnóstico.
import {OpenAIError} from './errors.mjs'
import {environmentName, serverKeyInfo} from './key.mjs'
import {createResponse, retrieveModel, textModel, transcribe} from './responses.mjs'

const PROBE_TTL_OK = 60000
const PROBE_TTL_FAIL = 10000
let cached

/** 0,5 s de silêncio em WAV 16 kHz mono. Basta para validar o endpoint de transcrição. */
export function silentWav(seconds = 0.5, rate = 16000) {
  const samples = Math.round(seconds * rate)
  const buffer = Buffer.alloc(44 + samples * 2)
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + samples * 2, 4); buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(samples * 2, 40)
  return new Blob([buffer], {type: 'audio/wav'})
}

async function step(id, label, run) {
  const started = Date.now()
  try {
    const detail = await run()
    return {id, label, ok: true, ms: Date.now() - started, detail: detail ?? 'Respondeu normalmente.'}
  } catch (error) {
    const known = error instanceof OpenAIError
    return {
      id, label, ok: false, ms: Date.now() - started,
      detail: known ? error.message : 'Falha inesperada na chamada.',
      code: known ? error.code : 'internal', requestId: known ? error.requestId ?? null : null,
    }
  }
}

export function keyStatus() {
  const info = serverKeyInfo()
  return {
    configured: info.state === 'ok', state: info.state, reason: info.reason ?? null,
    fingerprint: info.fingerprint ?? null, environment: environmentName(), model: textModel(),
  }
}

/** Consulta gratuita do modelo, com cache curto por instância. */
export async function probeConnection({force = false, signal} = {}) {
  const info = serverKeyInfo()
  const status = keyStatus()
  if (info.state !== 'ok') {
    const code = info.state === 'missing' ? 'key_missing' : 'key_malformed'
    const message = info.state === 'missing'
      ? `OPENAI_API_KEY não está definida neste ambiente (${status.environment}).`
      : `OPENAI_API_KEY ${info.reason}.`
    return {...status, ready: false, code, message, retryable: false}
  }
  const now = Date.now()
  if (!force && cached && cached.fingerprint === info.fingerprint && cached.model === status.model && cached.until > now) return cached.result
  let result
  try {
    await retrieveModel({key: info.key, model: status.model, signal, retries: 1})
    result = {...status, ready: true, code: null, message: 'Conexão com a OpenAI confirmada.', retryable: false}
  } catch (error) {
    if (signal?.aborted) throw error
    if (error instanceof OpenAIError && error.code === 'permission_denied') {
      // Chaves restritas podem não ler /models; uma geração mínima decide.
      try {
        await createResponse({key: info.key, input: 'ok', maxOutputTokens: 16, timeoutMs: 15000, retries: 0, signal, label: 'probe'})
        result = {...status, ready: true, code: null, message: 'Conexão com a OpenAI confirmada.', retryable: false}
      } catch (inner) {
        error = inner
      }
    }
    if (!result) {
      const known = error instanceof OpenAIError
      result = {
        ...status, ready: false, code: known ? error.code : 'internal',
        message: known ? error.message : 'Não foi possível verificar a conexão.',
        retryable: known ? error.retryable : true, requestId: known ? error.requestId ?? null : null,
      }
    }
  }
  cached = {fingerprint: info.fingerprint, model: status.model, result, until: now + (result.ready ? PROBE_TTL_OK : PROBE_TTL_FAIL)}
  return result
}

export function clearProbeCache() {
  cached = undefined
}

/** Diagnóstico completo: exercita exatamente o que o Auto Edit e o Copilot usam. */
export async function fullDiagnosis({signal} = {}) {
  const info = serverKeyInfo()
  const status = keyStatus()
  const checks = [{
    id: 'key', label: 'Chave OPENAI_API_KEY no servidor', ok: info.state === 'ok',
    detail: info.state === 'ok'
      ? `Presente (${info.fingerprint}) e com formato válido.`
      : info.state === 'missing' ? `Não definida no ambiente ${status.environment}.` : `Valor inválido: ${info.reason}.`,
    ms: 0,
  }]
  if (info.state !== 'ok') return {...status, ok: false, checks}
  const key = info.key
  checks.push(await step('model', `Acesso ao modelo ${status.model}`, async () => {
    await retrieveModel({key, model: status.model, signal, retries: 1})
  }))
  checks.push(await step('responses', 'Geração estruturada (Copilot e análises)', async () => {
    const {value} = await createResponse({
      key, instructions: 'Responda apenas com o JSON pedido.', input: 'ok',
      schema: {type: 'object', properties: {ok: {type: 'boolean'}}, required: ['ok'], additionalProperties: false},
      schemaName: 'editup_health', maxOutputTokens: 40, timeoutMs: 20000, retries: 1, signal, label: 'health:responses',
    })
    if (value.ok !== true && value.ok !== false) throw new OpenAIError({code: 'bad_output', message: 'Formato de resposta inesperado.'})
  }))
  checks.push(await step('transcription', 'Transcrição de áudio (Auto Edit)', async () => {
    await transcribe({key, file: silentWav(), granularities: ['word'], signal})
  }))
  return {...status, ok: checks.every(check => check.ok), checks, checkedAt: new Date().toISOString()}
}
