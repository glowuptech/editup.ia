export const SETUP_HINT = ' Defina OPENAI_API_KEY em Settings → Environment Variables da Vercel, marcando Preview e Production, e faça um novo deploy.'

export class OpenAIError extends Error {
  /**
   * @param {{status?: number, code?: string, message: string, retryable?: boolean, upstreamStatus?: number, requestId?: string}} input
   */
  constructor({status = 502, code = 'openai_error', message, retryable = false, upstreamStatus, requestId}) {
    super(message)
    this.name = 'OpenAIError'
    this.status = status
    this.code = code
    this.retryable = retryable
    this.upstreamStatus = upstreamStatus
    this.requestId = requestId
  }

  toJSON() {
    return {error: this.message, code: this.code, retryable: this.retryable, requestId: this.requestId ?? null}
  }
}

export const badRequest = message => new OpenAIError({status: 400, code: 'bad_request', message})

/** Remove qualquer trecho com aparência de chave antes de registrar ou devolver mensagens. */
export function redact(text) {
  return String(text ?? '').replace(/\bsk-[A-Za-z0-9_*.-]+/g, 'sk-…').replace(/\s+/g, ' ').trim().slice(0, 220)
}

/** Traduz uma resposta de erro da OpenAI para um erro acionável em português. */
export function classifyUpstream(upstreamStatus, body, requestId) {
  const detail = body?.error ?? {}
  const upstreamCode = String(detail.code ?? detail.type ?? '')
  const base = {upstreamStatus, requestId}
  if (upstreamStatus === 401) {
    const org = /organization|member of/i.test(String(detail.message))
    return new OpenAIError({
      ...base, status: 503, code: org ? 'org_membership' : 'invalid_api_key',
      message: org
        ? 'A chave configurada em OPENAI_API_KEY pertence a uma organização à qual a conta não tem acesso.' + SETUP_HINT
        : 'A OpenAI recusou a chave configurada em OPENAI_API_KEY: ela é inválida, foi revogada ou pertence a outro projeto.' + SETUP_HINT,
    })
  }
  if (upstreamStatus === 403) {
    const region = /unsupported_country/i.test(upstreamCode)
    return new OpenAIError({
      ...base, status: 503, code: region ? 'region_blocked' : 'permission_denied',
      message: region
        ? 'A OpenAI bloqueou o acesso a partir da região do servidor.'
        : 'A chave não tem permissão para este recurso. Confira as permissões da chave e do projeto no painel da OpenAI.',
    })
  }
  if (upstreamStatus === 404) {
    return new OpenAIError({...base, status: 502, code: 'model_not_found', message: 'O modelo configurado não está disponível para esta chave. Ajuste EDITUP_OPENAI_MODEL ou libere o modelo no projeto da OpenAI.'})
  }
  if (upstreamStatus === 413) {
    return new OpenAIError({...base, status: 413, code: 'payload_too_large', message: 'O conteúdo enviado é maior do que a OpenAI aceita.'})
  }
  if (upstreamStatus === 429) {
    if (/insufficient_quota|billing/i.test(upstreamCode + ' ' + detail.message)) {
      return new OpenAIError({...base, status: 503, code: 'insufficient_quota', message: 'A conta da OpenAI está sem saldo ou atingiu o limite de gastos. Verifique o faturamento em platform.openai.com.'})
    }
    return new OpenAIError({...base, status: 429, code: 'rate_limited', retryable: true, message: 'A OpenAI limitou temporariamente as requisições. Aguarde alguns segundos e tente de novo.'})
  }
  if (upstreamStatus >= 500) {
    return new OpenAIError({...base, status: 502, code: 'upstream_unavailable', retryable: true, message: 'A OpenAI está instável no momento. Tente novamente em instantes.'})
  }
  return new OpenAIError({...base, status: 502, code: 'upstream_rejected', message: `A OpenAI rejeitou a requisição${detail.message ? `: ${redact(detail.message)}` : '.'}`})
}
