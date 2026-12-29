'use client'

import useSWR from 'swr'

export type OpenAIStatus = {
  configured: boolean
  ready: boolean
  checked: boolean
  state: 'ok' | 'missing' | 'malformed'
  code: string | null
  message?: string
  reason: string | null
  fingerprint: string | null
  environment: string
  model: string
  retryable?: boolean
  requestId?: string | null
}

export type DiagnosisCheck = { id: string; label: string; ok: boolean; ms: number; detail: string; code?: string; requestId?: string | null }
export type Diagnosis = { ok: boolean; checks: DiagnosisCheck[]; checkedAt?: string; environment: string; model: string }

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error ?? 'Não foi possível falar com o servidor.')
  return data as T
}

const STATUS_URL = '/api/openai/status?probe=1'

/** Estado da conexão com a OpenAI, verificado no servidor com a chave OPENAI_API_KEY. */
export function useOpenAIStatus() {
  const { data, error, isLoading, isValidating, mutate } = useSWR<OpenAIStatus>(STATUS_URL, (url: string) => request<OpenAIStatus>(url), {
    revalidateOnFocus: false,
    dedupingInterval: 30000,
    shouldRetryOnError: false,
  })
  return {
    status: data,
    error: error instanceof Error ? error.message : undefined,
    loading: isLoading || isValidating,
    recheck: () => mutate(request<OpenAIStatus>(`${STATUS_URL}&fresh=1`), { revalidate: false }),
  }
}

export function runDiagnosis() {
  return request<Diagnosis>('/api/openai/health', { method: 'POST' })
}
