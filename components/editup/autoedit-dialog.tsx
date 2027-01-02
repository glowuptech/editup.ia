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
import { exportOutcomeStatus } from '@/lib/autoedit/export-status.mjs'
import { AIFirstLocal } from './ai-first-local'

type StageState = 'pending' | 'running' | 'done' | 'error' | 'skipped'
type Phase = 'config' | 'running' | 'review' | 'done' | 'error'
interface Issue { severity: 'error' | 'warning' | 'info'; code: string; message: string }
interface ProposalPlan {
  summary: string
  clips: Array<{id: string; assetId: string; from: number; to: number; role?: string; zoom?: number}>
  graphics: Array<{id: string; template: string; assetId: string; at: number; duration: number; reason: string; params?: {safePosition?: string}}>
  textEffects: Array<{id: string; templateId: string; assetId: string; at: number; duration: number; reason?: string; params?: {safePosition?: string}}>
  captions: {enabled: boolean}
  sfx: Array<{sound: string; at: number; reason?: string}>
  notes: string[]
}
interface Proposal { plan: ProposalPlan; requestMore: () => Promise<ProposalPlan> }
interface Outcome { runId: string; summary: string; issues: Issue[]; fixed: string[]; duration: number; notes: string[]; exportStatus: 'not-requested'|'failed'|'technical-only'|'visual-incomplete'|'visual-sampled'; visualReview?: {status:'reviewed'|'partial'|'unavailable'|'skipped';reviewedFrames:number} }

const STAGES = [
  { id: 'analise', label: 'Analisar mídia e silêncios' },
  { id: 'transcricao', label: 'Transcrever a fala com tempo por palavra' },
  { id: 'planejamento', label: 'Planejar cortes, legendas, gráficos e textos' },
  { id: 'montagem', label: 'Montar a sequência na timeline' },
  { id: 'motion', label: 'Aplicar legendas, motion graphics e sons' },
  { id: 'revisao', label: 'Revisar e corrigir a edição' },
  { id: 'exportacao', label: 'Renderizar e revisar MP4' },
] as const

const LANGUAGES = [
  { value: 'auto', label: 'Idioma falado (automático)' },
  { value: 'pt', label: 'Português' },
  { value: 'en', label: 'Inglês' },
  { value: 'es', label: 'Espanhol' },
]

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const safeZoneLabel = (position?: string) => ({upper:'parte superior',lower:'parte inferior',left:'lado esquerdo',right:'lado direito',center:'centro'}[position ?? ''] ?? '')
const safeZoneFor = (item: unknown) => {
  if (!item || typeof item !== 'object') return ''
  const params = (item as {params?: unknown}).params
  if (!params || typeof params !== 'object') return ''
  const position = (params as {safePosition?: unknown}).safePosition
  return typeof position === 'string' ? safeZoneLabel(position) : ''
}

function planTimelineTime(plan: ProposalPlan, assetId: string, sourceTime: number) {
  let cursor = 0
  for (const clip of plan.clips) {
    if (clip.assetId === assetId && sourceTime >= clip.from && sourceTime <= clip.to) return cursor + sourceTime - clip.from
    cursor += clip.to - clip.from
  }
  return null
}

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
  const [engineMode, setEngineMode] = useState<'existing'|'local'>('existing')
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
  const [autoExport, setAutoExport] = useState(true)
  const [language, setLanguage] = useState('auto')
  const [replace, setReplace] = useState(true)
  const [stages, setStages] = useState<Record<string, { state: StageState; detail?: string }>>({})
  const [error, setError] = useState('')
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [requestingSuggestions, setRequestingSuggestions] = useState(false)
  const [suggestionRounds, setSuggestionRounds] = useState(0)
  const [suggestionError, setSuggestionError] = useState('')
  const proposalRef = useRef<Proposal | null>(null)
  const approvalResolver = useRef<((plan: ProposalPlan) => void) | null>(null)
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
    setSuggestionError('')
    setSuggestionRounds(0)
    setProposal(null)
    proposalRef.current = null
    setStages({})
    try {
      const result = await runAutoEdit({
        ed, model: ed.aiModel, target: null,
        style,
        features,
        textEffectMode,
        textEffectIds: textEffectMode === 'automatic' ? [...TEXT_EFFECT_IDS] : selectedTextEffectIds,
        textEffectParams: resolvedTextEffectParams,
        language,
        replace,
        signal: abort.signal,
        onStage: (id: string, state: StageState, detail?: string) => setStages((prev) => ({ ...prev, [id]: { state, detail: detail ?? prev[id]?.detail } })),
        onPlan: (next: Proposal) => {
          setProposal(next)
          proposalRef.current = next
          setPhase('review')
          return new Promise<ProposalPlan>((resolve, reject) => {
            const onAbort = () => {
              approvalResolver.current = null
              reject(new DOMException('A revisão foi cancelada.', 'AbortError'))
            }
            abort.signal.addEventListener('abort', onAbort, {once: true})
            approvalResolver.current = (approved) => {
              abort.signal.removeEventListener('abort', onAbort)
              resolve(approved)
            }
            if (abort.signal.aborted) onAbort()
          })
        },
      })
      const notes: string[] = [...result.plan.notes]
      let visualReview: Awaited<ReturnType<typeof ed.exportCurrent>> = undefined
      const visualFixes: string[] = []
      let reviewedIssues: Issue[] = []
      let exportSucceeded = false
      if (autoExport) {
        setStages(prev => ({...prev, exportacao:{state:'running',detail:'Renderizando e amostrando o MP4'}}))
        try {
          visualReview = await ed.exportCurrent(abort.signal, result.plan.audio.normalize ? result.plan.audio.targetLufs : undefined, true, true)
          const positionOptions = ['upper','lower','left','right','center'] as const
          const currentClips = new Map(ed.getProject().clips.map((clip: any) => [clip.id, clip]))
          const fixes = (visualReview?.fixes ?? []).filter(fix => {
            const clip = currentClips.get(fix.clipId) as any
            return positionOptions.includes(fix.safePosition) && clip?.kind === 'motion' && !clip.code
              && (TEXT_EFFECT_IDS.includes(clip.templateId) || ['caption','kinetic-caption','stat-counter','lower-third','cta-banner','title-card'].includes(clip.templateId))
          })
          if (fixes.length) {
            const ops = fixes.map(fix => {
              const clip = currentClips.get(fix.clipId) as any
              const key = ['caption','kinetic-caption'].includes(clip.templateId) ? 'position' : 'safePosition'
              return {type:'set_clip',ids:[fix.clipId],patch:{params:{...(clip.params ?? {}),[key]:fix.safePosition}}}
            })
            const applied = ed.applyEngineOps(ops,{runId:result.runId,label:'Correção de posição visual'})
            if (applied.ok) {
              visualFixes.push(...fixes.map(fix => fix.message))
              setStages(prev => ({...prev, exportacao:{state:'running',detail:'Posições ajustadas; renderizando e revisando novamente'}}))
              visualReview = await ed.exportCurrent(abort.signal, result.plan.audio.normalize ? result.plan.audio.targetLufs : undefined, true, false)
            } else {
              notes.push('Uma correção visual sugerida não pôde ser aplicada à timeline; confira o MP4 e os elementos manualmente.')
              visualReview = await ed.exportCurrent(abort.signal, result.plan.audio.normalize ? result.plan.audio.targetLufs : undefined, true, false)
            }
          }
          if (visualReview?.status === 'reviewed' || visualReview?.status === 'partial') {
            reviewedIssues = visualReview.issues.map(issue => ({severity:'warning',code:`visual_${issue.category}`,message:`${fmt(issue.at)} · ${issue.message}${issue.overlayId ? ` (${issue.overlayId})` : ''}`}))
            if (visualReview.status === 'reviewed') notes.push(`Revisão visual amostrou ${visualReview.reviewedFrames} quadro(s) do MP4 final; isso não valida os quadros intermediários.`)
            else notes.push(...visualReview.limitations)
          } else if (visualReview?.limitations.length) {
            notes.push(...visualReview.limitations)
          }
          exportSucceeded = true
          const exportStatus = exportOutcomeStatus({requested:autoExport,exported:exportSucceeded,visualReview})
          const stageDetail = exportStatus === 'visual-sampled'
            ? `${visualReview?.reviewedFrames ?? 0} quadro(s) amostrados; verificações técnicas aprovadas`
            : exportStatus === 'visual-incomplete'
              ? 'Verificações técnicas aprovadas; revisão visual parcial'
              : 'Verificações técnicas aprovadas; revisão visual indisponível'
          setStages(prev => ({...prev, exportacao:{state:'done',detail:stageDetail}}))
          notes.push('MP4 exportado; as verificações técnicas de resolução, FPS, duração, áudio esperado e decodificação foram aprovadas.')
        } catch (error) {
          setStages(prev => ({...prev, exportacao:{state:'error'}}))
          exportSucceeded = false
          notes.push('Montagem mantida na timeline. Exportação/revisão interrompida: ' + (error instanceof Error ? error.message : 'erro ao renderizar'))
        }
      } else {
        notes.push('Revisão do vídeo renderizado não executada porque a exportação automática foi desativada.')
      }
      setOutcome({
        runId: result.runId,
        summary: result.plan.summary,
        issues: [...result.review.issues,...reviewedIssues],
        fixed: [...result.review.fixed,...visualFixes],
        duration: result.review.duration,
        notes,
        exportStatus: exportOutcomeStatus({requested:autoExport,exported:exportSucceeded,visualReview}),
        ...(visualReview ? {visualReview:{status:visualReview.status,reviewedFrames:visualReview.reviewedFrames}} : {}),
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

  const askForMoreSuggestions = async () => {
    const current = proposalRef.current
    if (!current || requestingSuggestions || suggestionRounds >= 3) return
    setRequestingSuggestions(true)
    setSuggestionError('')
    setSuggestionRounds(count => count + 1)
    try {
      const plan = await current.requestMore()
      const updated = {...current, plan}
      proposalRef.current = updated
      setProposal(updated)
    } catch (suggestionFailure) {
      setSuggestionError(suggestionFailure instanceof Error ? suggestionFailure.message : 'Não foi possível gerar outra sugestão.')
    } finally {
      setRequestingSuggestions(false)
    }
  }

  const approveProposal = () => {
    const current = proposalRef.current
    if (!current || !approvalResolver.current) return
    setPhase('running')
    approvalResolver.current(current.plan)
    approvalResolver.current = null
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
        phase === 'config' && engineMode === 'local' ? (
          <button type="button" onClick={close} className="ml-auto h-8 rounded-md px-3 text-[12px] hover:bg-accent">Fechar</button>
        ) : phase === 'config' ? (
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
        ) : phase === 'review' ? (
          <>
            <button type="button" onClick={() => controller.current?.abort()} className="mr-auto h-8 rounded-md px-3 text-[12px] hover:bg-accent">Cancelar edição</button>
            <button type="button" onClick={() => void askForMoreSuggestions()} disabled={requestingSuggestions || suggestionRounds >= 3} className="h-8 rounded-md border border-border px-3 text-[12px] hover:bg-accent disabled:opacity-50">
              {requestingSuggestions ? 'Buscando alternativas…' : 'Mais sugestões'}
            </button>
            <button type="button" onClick={approveProposal} className="h-8 rounded-md bg-primary px-3 text-[12px] font-semibold text-primary-foreground hover:bg-primary/85">Aprovar e montar</button>
          </>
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
        {phase === 'config' && <div className="flex gap-2" role="group" aria-label="Modo de edição">
          <button type="button" aria-pressed={engineMode==='existing'} onClick={()=>setEngineMode('existing')} className={cn('rounded-md border border-border px-3 py-1.5 text-xs',engineMode==='existing'&&'bg-accent')}>AutoEdit atual</button>
          <button type="button" aria-pressed={engineMode==='local'} onClick={()=>setEngineMode('local')} className={cn('rounded-md border border-border px-3 py-1.5 text-xs',engineMode==='local'&&'bg-accent')}>AI-first local</button>
        </div>}
        {phase === 'config' && engineMode === 'local' && <AIFirstLocal format={{fps:ed.fps,width:ed.dims.w,height:ed.dims.h}} />}
        {phase === 'config' && engineMode === 'existing' && (
          <>
            <p className="text-xs text-muted-foreground">A IA analisa os takes e define a direção e a duração da montagem. Modelo compartilhado com o Inbox: <span className="font-medium text-foreground">{ed.aiModel}</span>.</p>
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
                {FEATURES.map((f: { id: string; label: string; available?: boolean }) => (
                  <label key={f.id} className="flex items-center justify-between gap-2 text-[12px]">
                    <span>
                      {f.label}
                      {f.available === false && <span className="block text-[10px] text-muted-foreground">Aguardando cadastro do catálogo</span>}
                    </span>
                    <Switch checked={!!features[f.id]} disabled={f.available === false} onCheckedChange={(v) => setFeatures((prev) => ({ ...prev, [f.id]: v }))} aria-label={f.label} />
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
As transições estão desativadas até que um novo catálogo de efeitos seja cadastrado.
              </p>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="text-[11px] font-medium text-muted-foreground">Gráficos, efeitos e referências de montagem</legend>
              <p className="rounded-md border border-dashed border-border px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                Apenas E002, E003 e E007 permanecem disponíveis. Gráficos, legendas automáticas, sons, trilhas e transições ficam desativados até o cadastro de novos efeitos.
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
              O áudio é enviado à OpenAI para transcrição e quadros representativos orientam a direção visual. O editor mantém cortes, takes, áudio e reenquadramento; somente E002, E003 e E007 ficam disponíveis enquanto os demais catálogos aguardam cadastro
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

        {phase === 'review' && proposal && (
          <div className="flex flex-col gap-3" aria-live="polite">
            <div className="rounded-md border border-primary/40 bg-primary/10 p-3">
              <p className="text-[13px] font-semibold">Plano visual para aprovação</p>
              <p className="mt-1 text-[12px] text-muted-foreground">A montagem ainda não foi aplicada. Revise a sequência e os pontos de ênfase; você pode pedir até três alternativas.</p>
              <p className="mt-2 text-[12px]">{proposal.plan.summary}</p>
            </div>
            <section aria-labelledby="proposal-sequence-heading">
              <h3 id="proposal-sequence-heading" className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Sequência e reenquadramentos</h3>
              <div className="flex gap-2 overflow-x-auto pb-2">
                {proposal.plan.clips.map((clip, index) => (
                  <article key={clip.id} className="min-w-36 flex-1 rounded-md border border-border bg-raised/40 p-2">
                    <p className="truncate text-[11px] font-semibold">{index + 1}. {ed.media.find(media => media.id === clip.assetId)?.name ?? 'Mídia'}</p>
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">{fmt(clip.from)}–{fmt(clip.to)}</p>
                    {clip.zoom && <p className="mt-1 text-[10px] text-primary">Zoom {clip.zoom.toFixed(2)}×</p>}
                    {clip.role && <p className="mt-1 text-[10px] text-muted-foreground">{clip.role}</p>}
                  </article>
                ))}
              </div>
            </section>
            <section aria-labelledby="proposal-events-heading">
              <h3 id="proposal-events-heading" className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Motions, animações e efeitos por momento</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {[...proposal.plan.graphics.map(item => ({id: item.id, name: item.template, assetId: item.assetId, at: item.at, reason: item.reason, kind: 'Motion'})),
                  ...proposal.plan.textEffects.map(item => ({id: item.id, name: item.templateId, assetId: item.assetId, at: item.at, reason: item.reason ?? '', kind: 'Texto'})),
                  ...proposal.plan.sfx.map((item, index) => ({id: `sfx-${index}-${item.sound}`, name: item.sound, assetId: '', at: item.at, reason: item.reason ?? '', kind: 'Som'}))]
                  .sort((left, right) => left.at - right.at)
                  .map(item => (
                    <article key={item.id} className="rounded-md border border-border px-2.5 py-2">
                      <div className="flex items-center justify-between gap-2"><span className="text-[11px] font-semibold">{item.name}</span><span className="font-mono text-[10px] text-muted-foreground">{fmt(item.assetId ? planTimelineTime(proposal.plan, item.assetId, item.at) ?? item.at : item.at)}</span></div>
                      <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{item.kind}{item.assetId ? ` · ${ed.media.find(media => media.id === item.assetId)?.name ?? 'Mídia'}` : ''}{safeZoneFor(item) ? ` · zona estimada: ${safeZoneFor(item)}` : ''}{item.reason ? ` · ${item.reason}` : ''}</p>
                    </article>
                  ))}
                {!proposal.plan.graphics.length && !proposal.plan.textEffects.length && !proposal.plan.sfx.length && <p className="rounded-md border border-dashed border-border p-3 text-[11px] text-muted-foreground">Nenhum motion ou efeito foi sugerido para esta montagem.</p>}
              </div>
            </section>
            <p className="text-[11px] text-muted-foreground">Legendas: {proposal.plan.captions.enabled ? 'incluídas onde há fala; palavras repetidas por motion são ocultadas para evitar duplicação.' : 'desativadas ou sem transcrição.'}</p>
            {proposal.plan.notes.length > 0 && <ul className="flex flex-col gap-1 rounded-md border border-border bg-raised/40 p-2.5 text-[10px] leading-relaxed text-muted-foreground">{proposal.plan.notes.slice(0, 5).map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}</ul>}
            {suggestionError && <p role="alert" className="text-[11px] text-destructive">{suggestionError}</p>}
          </div>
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
            <div role="status" className={cn('flex items-start gap-2.5 rounded-md border p-2.5 text-[11px] leading-relaxed', outcome.exportStatus === 'visual-sampled' ? 'border-primary/40 bg-primary/5' : 'border-border bg-raised/40')}>
              {outcome.exportStatus === 'visual-sampled'
                ? <Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
                : <AlertTriangle className={cn('mt-0.5 size-3.5 shrink-0', outcome.exportStatus === 'failed' ? 'text-destructive' : 'text-amber-400')} aria-hidden />}
              <span>
                {outcome.exportStatus === 'not-requested' && 'Exportação não solicitada; validação do MP4 não executada.'}
                {outcome.exportStatus === 'failed' && 'Exportação não concluída; validação do MP4 não aprovada.'}
                {outcome.exportStatus === 'visual-sampled' && 'MP4 exportado e validado tecnicamente; revisão visual por amostragem concluída, sem cobrir todos os quadros.'}
                {outcome.exportStatus === 'visual-incomplete' && 'MP4 exportado e validado tecnicamente; revisão visual parcial, sem confirmação completa.'}
                {outcome.exportStatus === 'technical-only' && 'MP4 exportado e validado tecnicamente; revisão visual não disponível.'}
              </span>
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
              <p className="text-[12px] text-muted-foreground">A revisão estrutural da timeline não encontrou lacunas, dessincronia nem cortes no meio de palavras. Isso não substitui a validação do MP4 indicada acima.</p>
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
