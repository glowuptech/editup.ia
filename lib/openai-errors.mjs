const KEY_PATTERN=/\bsk-[A-Za-z0-9_\-*]+/g

export function redactSecrets(text) {
  return String(text ?? '').replace(KEY_PATTERN,'sk-***')
}

function classify(status,code) {
  if (status===401) return {category:'invalid_key',status:502,
    error:'A OpenAI recusou a chave (inválida, revogada ou de outro projeto). Gere uma nova chave em platform.openai.com/api-keys e atualize OPENAI_API_KEY.'}
  if (status===403) return {category:'forbidden',status:502,
    error:'A chave não tem permissão para este recurso ou modelo. Libere o modelo no projeto OpenAI ou use outra chave.'}
  if (status===404 || code==='model_not_found') return {category:'model_unavailable',status:502,
    error:'O modelo configurado não existe ou não está liberado para esta chave. Ajuste EDITUP_OPENAI_MODEL.'}
  if (status===429 && code==='insufficient_quota') return {category:'no_credits',status:429,
    error:'A conta OpenAI está sem crédito ou atingiu o limite de gastos. Adicione saldo em platform.openai.com/settings/organization/billing.'}
  if (status===429) return {category:'rate_limit',status:429,
    error:'Limite de requisições da OpenAI atingido. Aguarde alguns segundos e tente de novo.'}
  if (status>=500) return {category:'provider_outage',status:503,
    error:'A OpenAI está instável no momento. Tente novamente em instantes.'}
  return {category:'bad_request',status:502,error:'A OpenAI rejeitou a requisição.'}
}

/**
 * Lê o corpo de erro de uma resposta da OpenAI e devolve uma falha classificada.
 * Registra no log do servidor apenas metadados (nunca a chave nem o conteúdo do pedido).
 */
export async function openAIFailure(response,context='') {
  const payload=await response.json().catch(()=>null)
  const detail=payload?.error ?? {}
  const code=typeof detail.code==='string' ? detail.code : typeof detail.type==='string' ? detail.type : null
  const requestId=response.headers.get('x-request-id')
  const base=classify(response.status,code)
  const provider=base.category==='bad_request' && detail.message ? redactSecrets(detail.message).slice(0,240) : null
  console.error('[openai]',JSON.stringify({context,status:response.status,code,category:base.category,requestId}))
  return {
    status:base.status,
    category:base.category,
    body:{
      error:provider ? `${base.error} ${provider}` : base.error,
      category:base.category,
      code,
      providerStatus:response.status,
      requestId
    }
  }
}
