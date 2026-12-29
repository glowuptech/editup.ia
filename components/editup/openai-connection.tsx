'use client'

import { useState } from 'react'
import { AlertTriangle, BrainCircuit, Check, Loader2, Stethoscope, X } from 'lucide-react'
import { runDiagnosis, useOpenAIStatus, type Diagnosis } from '@/lib/openai/use-openai-status'

export function OpenAIConnection() {
  const { status, error, loading, recheck } = useOpenAIStatus()
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null)
  const [diagnosing, setDiagnosing] = useState(false)
  const [diagnosisError, setDiagnosisError] = useState('')

  async function diagnose() {
    setDiagnosing(true)
    setDiagnosisError('')
    try {
      setDiagnosis(await runDiagnosis())
      await recheck()
    } catch (cause) {
      setDiagnosisError(cause instanceof Error ? cause.message : 'O diagnóstico não pôde ser concluído.')
    } finally {
      setDiagnosing(false)
    }
  }

  const ready = status?.ready === true
  const label = loading && !status ? 'Verificando…' : ready ? 'Conectada' : 'Indisponível'

  return (
    <section aria-labelledby="openai-heading" className="rounded-lg border border-border bg-raised/60">
      <div className="flex items-center gap-3 px-3 py-3">
        <BrainCircuit className="size-4 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h3 id="openai-heading" className="text-sm font-medium">OpenAI</h3>
          <p className="truncate text-[11px] text-muted-foreground">
            {status ? `${status.environment} · modelo ${status.model}${status.fingerprint ? ` · chave ${status.fingerprint}` : ''}` : 'Chave OPENAI_API_KEY do servidor'}
          </p>
        </div>
        <span role="status" className={`text-[11px] ${ready ? 'text-ai' : 'text-muted-foreground'}`}>{label}</span>
      </div>

      <div className="space-y-3 border-t border-border px-3 py-3 text-xs">
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {status && !ready && !error && (
          <p role="alert" className="flex items-start gap-2 text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>{status.message ?? 'A conexão com a OpenAI não está disponível.'}</span>
          </p>
        )}
        {ready && <p className="text-muted-foreground">{status?.message}</p>}
        {(status?.code === 'key_missing' || status?.code === 'key_malformed') && (
          <p className="text-muted-foreground">
            Cadastre a chave em Vercel, Settings, Environment Variables, com o nome OPENAI_API_KEY, marcada para Production e Preview. Depois faça um novo deploy.
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={loading || diagnosing} onClick={() => recheck()} className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs disabled:opacity-50">
            {loading && <Loader2 className="size-3 animate-spin" aria-hidden />} Testar conexão
          </button>
          <button type="button" disabled={diagnosing || !status?.configured} onClick={diagnose} className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs disabled:opacity-50">
            {diagnosing ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <Stethoscope className="size-3" aria-hidden />} Diagnóstico completo
          </button>
        </div>

        {diagnosisError && <p role="alert" className="text-destructive">{diagnosisError}</p>}
        {diagnosis && (
          <ul className="space-y-1.5" aria-label="Resultado do diagnóstico">
            {diagnosis.checks.map((check) => (
              <li key={check.id} className="flex items-start gap-2">
                {check.ok ? <Check className="mt-0.5 size-3.5 shrink-0 text-ai" aria-hidden /> : <X className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden />}
                <span className="min-w-0">
                  <span className="font-medium">{check.label}</span>
                  {check.ms > 0 && <span className="text-muted-foreground"> · {check.ms} ms</span>}
                  <span className="block text-muted-foreground">{check.detail}{check.requestId ? ` (ID ${check.requestId})` : ''}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
