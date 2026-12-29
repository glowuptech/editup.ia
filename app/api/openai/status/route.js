import {guardRequest, json, errorResponse} from '../../../../lib/openai/route.mjs'
import {keyStatus, probeConnection} from '../../../../lib/openai/health.mjs'

export const runtime = 'nodejs'
export const maxDuration = 30

// Sem ?probe: apenas lê a configuração (instantâneo, sem rede).
// Com ?probe=1: consulta gratuita ao modelo na OpenAI (cache curto). ?fresh=1 ignora o cache.
export async function GET(request) {
  const blocked = guardRequest(request, {bucket: 'openai-status', limit: 60})
  if (blocked) return blocked
  try {
    const params = new URL(request.url).searchParams
    if (!params.has('probe')) {
      const status = keyStatus()
      return json({...status, ready: status.configured, checked: false})
    }
    return json({...await probeConnection({force: params.has('fresh'), signal: request.signal}), checked: true})
  } catch (error) {
    return errorResponse(error, 'openai-status')
  }
}
