import {guardRequest, json, errorResponse} from '../../../../lib/openai/route.mjs'
import {clearProbeCache, fullDiagnosis} from '../../../../lib/openai/health.mjs'

export const runtime = 'nodejs'
export const maxDuration = 60

// Diagnóstico completo: chave, modelo, geração estruturada e transcrição. Consome centavos de token.
export async function POST(request) {
  const blocked = guardRequest(request, {bucket: 'openai-health', limit: 6})
  if (blocked) return blocked
  try {
    clearProbeCache()
    return json(await fullDiagnosis({signal: request.signal}))
  } catch (error) {
    return errorResponse(error, 'openai-health')
  }
}
