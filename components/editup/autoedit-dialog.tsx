'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, CircleDashed, Loader2, Undo2, Wand2, X } from 'lucide-react'
import { useEditor } from '@/lib/editup/store'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { Field, Modal, NativeSelect } from './ui-kit'
import { runAutoEdit, AutoEditError } from '@/lib/autoedit/client.mjs'
import { STYLE_LIST, FEATURES, defaultFeatures } from '@/lib/autoedit/styles.mjs'
import {normalizeTextEffectParams, TEXT_EFFECTS, TEXT_EFFECT_IDS} from '@/lib/editup/text-effects.mjs'
import {PropColor, PropSelect, PropSlider} from './inspector-controls'
import {TextEffectPreview} from './text-effect-preview'
import { useOpenAIStatus } from '@/lib/openai/use-openai-status'

type StageState = 'pending' | 'running' | 'done' | 'error' | 'skipped'
type Phase = 'config' | 'running' | 'done' | 'error'
interface Issue { severity: 'error' | 'warning' | 'info'; code: string; message: string }
interface Outcome { runId: string; summary: string; issues: Issue[]; fixed: string[]; duration: number; notes: string[] }

const STAGES = [
  { id: 'analise', label: 'Analisar mídia e silêncios' },
  { id: 'transcricao', label: 'Transcrever a fala com tempo por palavra' },
  { id: 'planejamento', label: 'Planejar cortes, legendas, gráficos e textos' },
  { id: 'montagem', label: 'Montar a sequência na timeline' },
  { id: 'motion', label: 'Aplicar legendas, motion graphics e sons' },
  { id: 'revisao', label: 'Revisar e corrigir a edição' },
  { id: 'exportacao', label: 'Exportar MP4' },
] as const

const LANGUAGES = [
  { value: 'auto', label: 'Idioma falado (automático)' },
  { value: 'pt', label: 'Português' },
  { value: 'en', label: 'Inglês' },
  { value: 'es', label: 'Espanhol' },
]

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

function StageIcon({ state }: { state: StageState }) {
  if (state === 'running') return <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden />
  if (state === 'done') return <Check className="size-3.5 text-primary" aria-hidden />
  if (state === 'error') return <X className="size-3.5 text-destructive" aria-hidden />
  return <CircleDashed className="size-3.5 text-muted-foreground/60" aria-hidden />
}

export function AutoEditDialog() {
  const ed = useEditor()
  const sources = useMemo(
    () => ed.media.filter((m) => m.kind !== 'image' && !m.name.startsWith('sfx-') && !m.name.startsWith('music-')),
    [ed.media],
  )
  const totalSeconds = sources.reduce((sum, m) => sum + m.duration, 0)
  const [phase, setPhase] = useState<Phase>('config')
  const [style, setStyle] = useState('dinamico')
  const [features, setFeatures] = useState<Record<string, boolean>>(() => defaultFeatures())
  const [textEffectMode, setTextEffectMode] = useState<'automatic' | 'selected'>('automatic')
  const [selectedTextEffectIds, setSelectedTextEffectIds] = useState<string[]>(() => [...TEXT_EFFECT_IDS])
  const [textEffectParams, setTextEffectParams] = useState<Record<string, Record<string, unknown>>>(() => Object.fromEntries(TEXT_EFFECTS.map(effect => [effect.id, normalizeTextEffectParams(effect.id, effect.defaultParams)!])))
  const [globalTextStyle, setGlobalTextStyle] = useState<Record<string, unknown>>(() => {
    const defaults = normalizeTextEffectParams('E002', TEXT_EFFECTS[0].defaultParams)! as Record<string, unknown>
    const sharedKeys = ['fontFamily', 'textColor', 'highlightColor', 'colorMode', 'gradientStart', 'gradientEnd', 'backgroundColor', 'backgroundOpacity'] as const
    return Object.fromEntries(sharedKeys.map(key => [key, defaults[key] ?? '#FF8AC8']))
  })
  const resolvedTextEffectParams = Object.fromEntries(TEXT_EFFECTS.map(effect => [effect.id, normalizeTextEffectParams(effect.id, {...textEffectParams[effect.id], ...globalTextStyle})!]))
  const [brief, setBrief] = useState('')
  const [model, setModel] = useState('')
  const [target, setTarget] = useState('')
  const [autoExport, setAutoExport] = useState(true)
  const [language, setLanguage] = useState('auto')
  const [replace, setReplace] = useState(true)
  const [stages, setStages] = useState<Record<string, { state: StageState; detail?: string }>>({})
  const [error, setError] = useState('')
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const controller = useRef<AbortController | null>(null)
  const hasTimeline = ed.clips.length > 0
  const selectedStyle = STYLE_LIST.find((s: { id: string }) => s.id === style)
  const openai = useOpenAIStatus()
  const openaiReady = openai.status?.ready === true
  const needsReplaceConsent = hasTimeline && !replace
  const missingTextEffectSelection = textEffectMode === 'selected' && selectedTextEffectIds.length === 0
  const blocker = !sources.length
    ? 'Importe ao menos um vídeo ou áudio na biblioteca.'
    : needsReplaceConsent
      ? 'Ative "Substituir a timeline atual" para continuar.'
      : missingTextEffectSelection
        ? 'Selecione ao menos uma animação de texto ou ative a escolha automática.'
        : openai.loading && !openai.status
          ? 'Verificando a conexão com a OpenAI…'
          : !openaiReady
            ? openai.error ?? openai.status?.message ?? 'A conexão com a OpenAI não está disponível.'
            : ''

  const close = useCallback(() => {
    controller.current?.abort()
    ed.set({ dialog: null })
  }, [ed])

  const start = async () => {
    const abort = new AbortController()
    controller.current = abort
    setPhase('running')
    setError('')
    setStages({})
    try {
      const result = await runAutoEdit({
        ed, brief, model: model.trim() || openai.status?.model || undefined, target: target ? Number(target) : null,
        style,
        features,
        textEffectMode,
        textEffectIds: textEffectMode === 'automatic' ? [...TEXT_EFFECT_IDS] : selectedTextEffectIds,
        textEffectParams: resolvedTextEffectParams,
        language,
        replace,
        signal: abort.signal,
        onStage: (id: string, state: StageState, detail?: string) => setStages((prev) => ({ ...prev, [id]: { state, detail: detail ?? prev[id]?.detail } })),
      })
      const notes: string[] = [...result.plan.notes]
      if (autoExport) {
        setStages(prev => ({...prev, exportacao:{state:'running',detail:'Renderizando MP4'}}))
        try {
          await ed.exportCurrent(abort.signal, result.plan.audio.normalize ? result.plan.audio.targetLufs : undefined)
          setStages(prev => ({...prev, exportacao:{state:'done'}}))
          notes.push('MP4 exportado.')
        } catch (error) {
          setStages(prev => ({...prev, exportacao:{state:'error'}}))
          notes.push('Montagem mantida na timeline. Exportação interrompida: ' + (error instanceof Error ? error.message : 'erro ao renderizar'))
        }
      }
      setOutcome({
        runId: result.runId,
        summary: result.plan.summary,
        issues: result.review.issues,
        fixed: result.review.fixed,
        duration: result.review.duration,
        notes,
      })
      setPhase('done')
    } catch (e) {
      if (abort.signal.aborted) {
        setPhase('config')
        return
      }
      setError(e instanceof AutoEditError || e instanceof Error ? e.message : 'A edição automática falhou.')
      setPhase('error')
      void openai.recheck()
    }
  }

  const undo = () => {
    if (outcome) ed.revertRun(outcome.runId)
    ed.set({ dialog: null })
  }

  const problems = outcome?.issues.filter((i) => i.severity !== 'info') ?? []

  return (
    <Modal
      title="AutoEdit com IA"
      description="Analisa os takes, monta a sequência e exporta o vídeo."
      icon={Wand2}
      onClose={close}
      className="max-w-xl"
      footer={
        phase === 'config' ? (
          <>
            <span className="mr-auto text-[11px] text-muted-foreground">
              {sources.length ? `${sources.length} arquivo(s) · ${fmt(totalSeconds)}` : 'Nenhuma mídia na biblioteca'}
            </span>
            <button type="button" onClick={close} className="h-8 rounded-md px-3 text-[12px] hover:bg-accent">Cancelar</button>
            <button
              type="button"
              disabled={!!blocker}
              onClick={start}
              className="flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[12px] font-semibold text-primary-foreground hover:bg-primary/85 disabled:opacity-45"
            >
              <Wand2 className="size-3.5" aria-hidden /> Editar com IA
            </button>
          </>
        ) : phase === 'running' ? (
          <button type="button" onClick={() => controller.current?.abort()} className="ml-auto h-8 rounded-md border border-border px-3 text-[12px] hover:bg-accent">
            Cancelar análise
          </button>
        ) : phase === 'done' ? (
          <>
            <button type="button" onClick={undo} className="mr-auto flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] hover:bg-accent">
              <Undo2 className="size-3.5" aria-hidden /> Desfazer edição
            </button>
            <button type="button" onClick={() => ed.set({ dialog: null })} className="h-8 rounded-md bg-primary px-3 text-[12px] font-semibold text-primary-foreground hover:bg-primary/85">
              Ver na timeline
            </button>
          </>
        ) : phase === 'error' ? (
          <>
            <button type="button" onClick={close} className="ml-auto h-8 rounded-md px-3 text-[12px] hover:bg-accent">Fechar</button>
            <button type="button" onClick={() => setPhase('config')} className="h-8 rounded-md bg-primary px-3 text-[12px] font-semibold text-primary-foreground hover:bg-primary/85">
              Voltar às opções
            </button>
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4 p-4">
        {phase === 'config' && (
          <>
            <label className="grid gap-1 text-sm">Orientação da edição
              <textarea className="rounded border bg-background p-2" value={brief} maxLength={2000} onChange={e => setBrief(e.target.value)} placeholder="Abra pelo resultado e depois mostre como foi feito." />
            </label>
            <label className="grid gap-1 text-sm">Modelo OpenAI para montagem e direção visual
              <input className="rounded border bg-background p-2" value={model} onChange={e => setModel(e.target.value)} placeholder={openai.status?.model || 'Modelo configurado no servidor'} maxLength={60} />
            </label>
            <label className="grid gap-1 text-sm">Duração máxima em segundos (opcional)
              <input type="number" min={1} max={36000} className="rounded border bg-background p-2" value={target} onChange={e => setTarget(e.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={autoExport} onChange={e => setAutoExport(e.target.checked)} />Exportar MP4 após a revisão</label>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-[11px] font-medium text-muted-foreground">Estilo da edição</legend>
              <div className="grid grid-cols-2 gap-2">
                {STYLE_LIST.map((s: { id: string; label: string; hint: string }) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={style === s.id}
                    onClick={() => setStyle(s.id)}
                    className={cn(
                      'flex flex-col gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors',
                      style === s.id ? 'border-primary bg-primary/10' : 'border-border hover:border-border-strong hover:bg-accent/60',
                    )}
                  >
                    <span className="text-[12px] font-semibold">{s.label}</span>
                    <span className="text-[11px] leading-snug text-muted-foreground">{s.hint}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-[11px] font-medium text-muted-foreground">O que a IA pode fazer</legend>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                {FEATURES.map((f: { id: string; label: string }) => (
                  <label key={f.id} className="flex items-center justify-between gap-2 text-[12px]">
                    <span>{f.label}</span>
                    <Switch checked={!!features[f.id]} onCheckedChange={(v) => setFeatures((prev) => ({ ...prev, [f.id]: v }))} aria-label={f.label} />
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-[11px] font-medium text-muted-foreground">Animações de texto</legend>
              <label className="flex items-center justify-between gap-3 rounded-md border border-border bg-raised/40 px-2.5 py-2 text-[12px]">
                <span>
                  <span className="font-medium">Escolha automática pela IA</span>
                  <span className="block text-[11px] leading-relaxed text-muted-foreground">A IA escolhe entre as animações disponíveis.</span>
                </span>
                <Switch checked={textEffectMode === 'automatic'} onCheckedChange={(checked) => setTextEffectMode(checked ? 'automatic' : 'selected')} aria-label="Escolha automática de animações pela IA" />
              </label>
              <p className="text-[11px] leading-relaxed text-muted-foreground">{textEffectMode === 'selected' ? 'No modo manual, cada animação marcada será aplicada a uma frase falada compatível. Se faltar fala adequada, o resultado informará qual não pôde ser inserida.' : 'No modo automático, a IA escolhe entre as animações marcadas e pode decidir não inserir nenhuma.'}</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {TEXT_EFFECTS.map((effect: {id: string; name: string; description: string; previewText: string}) => {
                  const checked = selectedTextEffectIds.includes(effect.id)
                  const params = resolvedTextEffectParams[effect.id]
                  return (
                    <label key={effect.id} className={cn('min-w-0 cursor-pointer overflow-hidden rounded-md border transition-colors', checked ? 'border-primary/70 bg-primary/5' : 'border-border hover:border-border-strong')}>
                      <span className="block aspect-video overflow-hidden bg-black"><TextEffectPreview templateId={effect.id} params={params} /></span>
                      <span className="flex items-start gap-2.5 p-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => {
                            const enabled = event.currentTarget.checked
                            setSelectedTextEffectIds((current) => enabled ? [...new Set([...current, effect.id])] : current.filter((id) => id !== effect.id))
                            setTextEffectMode('selected')
                          }}
                          aria-label={`Selecionar animação ${effect.id} · ${effect.name}`}
                          className="mt-0.5 size-3.5 shrink-0 accent-primary"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-[12px] font-semibold"><span className="mr-1.5 font-mono text-primary">{effect.id}</span>{effect.name}</span>
                          <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">{effect.description}</span>
                          <span className="mt-1.5 block truncate rounded bg-background/60 px-1.5 py-1 text-[10px] text-foreground/80">{effect.previewText.replace(/[\*\[\]]/g, '')}</span>
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>
              {missingTextEffectSelection && <p role="alert" className="text-[11px] text-destructive">Selecione ao menos uma animação ou ative a escolha automática.</p>}
              <div className="flex flex-col gap-1.5 border-t border-border pt-2">
                <span className="text-[11px] font-medium text-muted-foreground">Aparência global compartilhada</span>
                <div className="flex flex-col gap-2 rounded-md border border-border px-2.5 py-2">
                  <PropSelect label="Fonte" value={String(globalTextStyle.fontFamily)} onChange={fontFamily => setGlobalTextStyle(current => ({...current, fontFamily}))} options={['Geist', 'Geist Mono', 'Arial', 'Montserrat', 'Georgia', 'Impact', 'Arial Black']} />
                  <PropSelect label="Cor animada" value={String(globalTextStyle.colorMode)} onChange={colorMode => setGlobalTextStyle(current => ({...current, colorMode}))} options={[{value: 'gradient', label: 'Gradiente'}, {value: 'solid', label: 'Cor sólida'}]} />
                  <PropColor label="Texto" value={String(globalTextStyle.textColor)} onChange={textColor => setGlobalTextStyle(current => ({...current, textColor}))} />
                  <PropColor label="Destaque" value={String(globalTextStyle.highlightColor)} onChange={highlightColor => setGlobalTextStyle(current => ({...current, highlightColor}))} />
                  <PropColor label="Gradiente A" value={String(globalTextStyle.gradientStart)} onChange={gradientStart => setGlobalTextStyle(current => ({...current, gradientStart}))} />
                  <PropColor label="Gradiente B" value={String(globalTextStyle.gradientEnd)} onChange={gradientEnd => setGlobalTextStyle(current => ({...current, gradientEnd}))} />
                  <PropColor label="Fundo" value={String(globalTextStyle.backgroundColor)} onChange={backgroundColor => setGlobalTextStyle(current => ({...current, backgroundColor}))} />
                  <PropSlider label="Opacidade" value={Number(globalTextStyle.backgroundOpacity)} min={0} max={100} unit="%" onChange={backgroundOpacity => setGlobalTextStyle(current => ({...current, backgroundOpacity}))} />
                  <p className="text-[10px] leading-relaxed text-muted-foreground">Estas propriedades definem a identidade visual comum a todas as animações.</p>
                </div>
                <span className="mt-1 text-[11px] font-medium text-muted-foreground">Ajustes por animação</span>
                {TEXT_EFFECTS.map(effect => {
                  const params = textEffectParams[effect.id]
                  const previewParams = resolvedTextEffectParams[effect.id]
                  const updateParams = (patch: Record<string, unknown>) => setTextEffectParams(current => ({...current, [effect.id]: {...current[effect.id], ...patch}}))
                  return <details key={effect.id} className="rounded-md border border-border px-2.5 py-2">
                    <summary className="cursor-pointer text-[11px] font-medium">{effect.id} · {effect.name}</summary>
                    <div className="mt-2 flex flex-col gap-2">
                      <div className="aspect-video overflow-hidden rounded-md border border-border bg-black"><TextEffectPreview templateId={effect.id} params={previewParams} /></div>
                      <PropSlider label="Tamanho" value={Number(params.fontScale)} min={effect.id === 'E003' ? 0.06 : 0.04} max={effect.id === 'E003' ? 0.2 : 0.18} step={0.001} onChange={fontScale => updateParams({fontScale})} />
                      <PropSlider label="Peso" value={Number(params.fontWeight)} min={300} max={900} step={100} onChange={fontWeight => updateParams({fontWeight})} />
                      {effect.id === 'E007' && <PropColor label="Cursor" value={String(params.cursorColor)} onChange={cursorColor => updateParams({cursorColor})} />}
                      {(effect.id === 'E002' || effect.id === 'E007') && <>
                        <PropSelect label="Quebra" value={String(params.lineMode)} onChange={lineMode => updateParams({lineMode})} options={[{value: 'auto', label: 'Automática'}, {value: 'manual', label: 'Manual'}]} />
                        <PropSlider label="Largura" value={Number(params.lineWidth)} min={30} max={100} unit="%" onChange={lineWidth => updateParams({lineWidth})} />
                        <PropSlider label="Máx. linhas" value={Number(params.maxLines)} min={1} max={8} onChange={maxLines => updateParams({maxLines})} />
                      </>}
                      <p className="text-[10px] leading-relaxed text-muted-foreground">Ajustes de tamanho e composição continuam independentes; a IA define o texto e o posicionamento.</p>
                    </div>
                  </details>
                })}
              </div>
              <p className="text-[10px] leading-relaxed text-muted-foreground">A IA só pode usar palavras encontradas na transcrição e nunca executa código dos templates.</p>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="text-[11px] font-medium text-muted-foreground">Transições</legend>
              <p className="rounded-md border border-dashed border-border px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                Nenhuma transição foi fornecida no código ainda. As opções selecionáveis aparecerão aqui quando os recursos forem adicionados.
              </p>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="text-[11px] font-medium text-muted-foreground">Gráficos, efeitos e referências de montagem</legend>
              <p className="rounded-md border border-dashed border-border px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                Nenhum recurso foi fornecido no código ainda. As opções selecionáveis aparecerão aqui quando os recursos forem adicionados.
              </p>
            </fieldset>

            <Field label="Idioma da fala">
              <NativeSelect value={language} onChange={setLanguage} options={LANGUAGES} label="Idioma da fala" />
            </Field>

            {hasTimeline && (
              <label className="flex items-start justify-between gap-3 rounded-md border border-border bg-raised/40 p-2.5 text-[12px]">
                <span>
                  <span className="font-medium">Substituir a timeline atual</span>
                  <span className="block text-[11px] text-muted-foreground">A edição automática parte das mídias da biblioteca. Você pode desfazer depois.</span>
                </span>
                <Switch checked={replace} onCheckedChange={setReplace} aria-label="Substituir a timeline atual" />
              </label>
            )}

            {blocker ? (
              <div role="status" className="flex items-start justify-between gap-3 rounded-md border border-amber-400/40 bg-amber-400/10 p-2.5 text-[12px]">
                <span className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-400" aria-hidden />
                  <span>{blocker}</span>
                </span>
                {sources.length > 0 && !needsReplaceConsent && !openai.loading && (
                  <button type="button" onClick={() => void openai.recheck()} className="shrink-0 rounded border border-border px-2 py-1 text-[11px] hover:bg-accent">
                    Verificar de novo
                  </button>
                )}
              </div>
            ) : (
              <p role="status" className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <Check className="size-3.5 text-primary" aria-hidden /> Conexão com a OpenAI confirmada ({openai.status?.model}).
              </p>
            )}

            <p className="rounded-md border border-border bg-raised/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
              O áudio é enviado à OpenAI para transcrição e quadros representativos dos vídeos para orientar a direção visual. Os cortes, legendas e gráficos são montados no seu navegador pelo motor do editor
              {selectedStyle ? ` no estilo ${selectedStyle.label}.` : '.'}
            </p>
          </>
        )}

        {phase === 'running' && (
          <ol className="flex flex-col gap-2" aria-live="polite">
            {STAGES.map((s) => {
              const current = stages[s.id]
              const state: StageState = current?.state ?? 'pending'
              return (
                <li key={s.id} className="flex items-start gap-2.5 text-[12px]">
                  <span className="mt-0.5"><StageIcon state={state} /></span>
                  <span className="min-w-0 flex-1">
                    <span className={cn(state === 'pending' && 'text-muted-foreground')}>{s.label}</span>
                    {current?.detail && <span className="block truncate text-[11px] text-muted-foreground">{current.detail}</span>}
                  </span>
                </li>
              )
            })}
          </ol>
        )}

        {phase === 'done' && outcome && (
          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-2.5 rounded-md border border-primary/40 bg-primary/10 p-3">
              <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <div className="text-[12px]">
                <p className="font-semibold">Edição aplicada: {fmt(outcome.duration)} na timeline</p>
                <p className="mt-0.5 text-muted-foreground">{outcome.summary}</p>
              </div>
            </div>
            {outcome.fixed.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] font-medium text-muted-foreground">Corrigido automaticamente na revisão</p>
                <ul className="flex flex-col gap-1 text-[12px]">
                  {outcome.fixed.map((m, i) => <li key={i} className="flex gap-2"><Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />{m}</li>)}
                </ul>
              </div>
            )}
            {problems.length > 0 ? (
              <div>
                <p className="mb-1 text-[11px] font-medium text-muted-foreground">Pontos para você conferir</p>
                <ul className="flex flex-col gap-1 text-[12px]">
                  {problems.map((p, i) => (
                    <li key={i} className="flex gap-2">
                      <AlertTriangle className={cn('mt-0.5 size-3.5 shrink-0', p.severity === 'error' ? 'text-destructive' : 'text-amber-400')} aria-hidden />
                      {p.message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-[12px] text-muted-foreground">A revisão não encontrou lacunas, dessincronia nem cortes no meio de palavras.</p>
            )}
            {outcome.notes.length > 0 && (
              <ul className="flex flex-col gap-1 rounded-md border border-border bg-raised/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground" aria-label="Notas da análise">
                {outcome.notes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}
              </ul>
            )}
          </div>
        )}

        {phase === 'error' && (
          <div role="alert" className="flex items-start gap-2.5 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-[12px] text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>{error}</p>
          </div>
        )}
      </div>
    </Modal>
  )
}
