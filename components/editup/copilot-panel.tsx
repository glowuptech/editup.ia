'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  ArrowUp,
  AudioLines,
  Captions,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Clapperboard,
  Cpu,
  Film,
  History,
  LayoutTemplate,
  Loader2,
  MessageSquarePlus,
  Palette,
  Paperclip,
  PanelRightClose,
  Server,
  Shapes,
  Sparkles,
  Square,
  Undo2,
  VolumeX,
  X,
  Code2,
  type LucideIcon,
} from 'lucide-react'
import { useEditor, usePlaybackControls } from '@/lib/editup/store'
import { uid } from '@/lib/editup/types'
import { cn } from '@/lib/utils'
import EditingWorkflow from '../EditingWorkflow'
import { toLegacy, fromLegacy, legacyAssets } from '@/lib/editup/legacy-bridge'
import { Dropdown, IconButton, MenuList, PanelHeader } from './ui-kit'
import { runAgent } from '@/lib/agent/client.mjs'

/* ---------------- Tipos ---------------- */

interface Step {
  id: string
  label: string
  detail: string[]
  dur: number
  elapsed: number
}

type Decision = 'pending' | 'accepted' | 'rejected' | 'undone'

interface ToolEvent {
  id: string
  name: string
  status: 'running' | 'ok' | 'error'
  summary: string
}

const TOOL_LABELS: Record<string, string> = {
  get_timeline: 'Lendo a timeline',
  list_media: 'Listando mídias',
  apply_ops: 'Aplicando edição',
  analyze_timeline: 'Auditando a timeline',
  sample_frames: 'Olhando quadros da mídia',
  preview_timeline_frames: 'Revisando o resultado',
  transcribe_media: 'Transcrevendo a fala',
  list_skills: 'Consultando skills',
  read_skill: 'Lendo skill',
  read_skill_file: 'Lendo arquivo da skill',
  run_skill_script: 'Executando script da skill',
  list_templates: 'Consultando modelos',
  read_template: 'Lendo modelo',
  validate_composition: 'Validando composição',
  delegate: 'Consultando modelo especialista',
}

interface Msg {
  id: string
  role: 'user' | 'assistant'
  text: string
  attachments?: string[]
  steps?: Step[]
  status?: 'running' | 'streaming' | 'done' | 'stopped'
  elapsedMs?: number
  processOpen?: boolean
  batchId?: string
  changes?: { clips: number; markers: number }
  decision?: Decision
  model?: string
  tools?: ToolEvent[]
  startedAt?: number
}

interface Shortcut {
  id: string
  label: string
  prompt: string
  icon: LucideIcon
}

const SHORTCUTS: Shortcut[] = [
  { id: 'montage', label: 'Montagem inicial', prompt: 'Faça uma montagem inicial do material bruto com cortes dinâmicos.', icon: Clapperboard },
  { id: 'silence', label: 'Remover silêncios', prompt: 'Remova os silêncios e as pausas longas da entrevista.', icon: VolumeX },
  { id: 'captions', label: 'Adicionar legendas', prompt: 'Adicione legendas automáticas em português com destaque nas palavras-chave.', icon: Captions },
  { id: 'audio', label: 'Corrigir áudio', prompt: 'Corrija o áudio da voz: reduza ruído, equalize e normalize o volume.', icon: AudioLines },
  { id: 'motion', label: 'Gerar motion graphics', prompt: 'Gere motion graphics para destacar os números e o ponto-chave do vídeo.', icon: Shapes },
  { id: 'broll', label: 'Sugerir B-roll', prompt: 'Sugira e posicione B-roll nos trechos em que só aparece a entrevista.', icon: Film },
  { id: 'brand', label: 'Aplicar identidade visual', prompt: 'Aplique a identidade visual da marca Aurora Café: cores, LUT e logo.', icon: Palette },
  { id: 'template', label: 'Modelos de montagem', prompt: 'Aplique um modelo de montagem de entrevista dinâmica com lower third.', icon: LayoutTemplate },
]

const ENGINES = {
  local: { label: 'OpenAI · API', icon: Server, models: ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.1-terra'] },
  external: { label: 'OpenAI · API', icon: Server, models: ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.1-terra'] },
} as const
type EngineId = keyof typeof ENGINES

function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('**') ? (
          <strong key={i} className="font-semibold text-foreground">
            {p.slice(2, -2)}
          </strong>
        ) : p.startsWith('`') ? (
          <code key={i} className="rounded bg-raised-2 px-1 py-px font-mono text-[11px] text-primary">
            {p.slice(1, -1)}
          </code>
        ) : p.startsWith('*') && p.length > 2 ? (
          <em key={i}>{p.slice(1, -1)}</em>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  )
}

function Markdown({ text }: { text: string }) {
  const blocks: React.ReactNode[] = []
  const lines = text.split('\n')
  let i = 0
  let k = 0
  while (i < lines.length) {
    const l = lines[i]
    if (l.startsWith('```')) {
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++])
      i++
      blocks.push(
        <pre key={k++} className="overflow-auto rounded-md border border-border bg-background/70 p-2 font-mono text-[11px] leading-relaxed select-text">
          {code.join('\n')}
        </pre>,
      )
    } else if (/^#{1,3}\s/.test(l)) {
      blocks.push(
        <h4 key={k++} className="pt-1 text-[12px] font-semibold text-foreground">
          <Inline text={l.replace(/^#+\s/, '')} />
        </h4>,
      )
      i++
    } else if (/^[-*]\s/.test(l)) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s/.test(lines[i])) items.push(lines[i++].replace(/^[-*]\s/, ''))
      blocks.push(
        <ul key={k++} className="flex list-disc flex-col gap-0.5 pl-4 marker:text-muted-foreground">
          {items.map((t, j) => (
            <li key={j}>
              <Inline text={t} />
            </li>
          ))}
        </ul>,
      )
    } else if (/^\d+\.\s/.test(l)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s/.test(lines[i])) items.push(lines[i++].replace(/^\d+\.\s/, ''))
      blocks.push(
        <ol key={k++} className="flex list-decimal flex-col gap-0.5 pl-4 marker:text-muted-foreground">
          {items.map((t, j) => (
            <li key={j}>
              <Inline text={t} />
            </li>
          ))}
        </ol>,
      )
    } else if (l.startsWith('>')) {
      blocks.push(
        <blockquote key={k++} className="border-l-2 border-primary/60 pl-2.5 text-muted-foreground">
          <Inline text={l.replace(/^>\s?/, '')} />
        </blockquote>,
      )
      i++
    } else if (l.trim() === '') i++
    else {
      blocks.push(
        <p key={k++}>
          <Inline text={l} />
        </p>,
      )
      i++
    }
  }
  return <div className="flex flex-col gap-2 text-[12px] leading-relaxed text-foreground/90 select-text">{blocks}</div>
}

/* ---------------- Painel ---------------- */

const fmtSec = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`

export function CopilotPanel() {
  const ed = useEditor()
  const playback = usePlaybackControls()
  const [messages, setMessages] = useState<Msg[]>([])
  const [workflow, setWorkflow] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [attach, setAttach] = useState<string[]>([])
  const [engine, setEngine] = useState<EngineId>('external')
  const model = ed.aiModel
  const [selectionOnly, setSelectionOnly] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const requestRef = useRef<AbortController | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [messages])

  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [input])

  const send = async (text: string, shortcutId: string | null = null) => {
    const prompt = text.trim()
    if (!prompt || busy) return
    if (shortcutId === 'montage' || shortcutId === 'captions' || shortcutId === 'template') { setWorkflow(shortcutId === 'template' ? 'templates' : shortcutId); return }
    const runId = uid('run')
    const userMsg: Msg = { id: uid('m'), role: 'user', text: prompt, attachments: attach }
    const aMsg: Msg = { id: uid('m'), role: 'assistant', text: '', status: 'running', model, tools: [], startedAt: Date.now(), batchId: runId, processOpen: true }
    const history = messages
      .filter((m) => m.text && m.status !== 'running')
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.text }))
    setMessages(m => [...m, userMsg, aMsg])
    setInput(''); setAttach([]); setBusy(true); stick.current = true
    const controller = new AbortController()
    requestRef.current = controller
    const patch = (fn: (m: Msg) => Msg) => setMessages(ms => ms.map(m => m.id === aMsg.id ? fn(m) : m))
    const finish = (text: string, status: Msg['status']) => {
      const touched = ed.hasRun(runId)
      const clipsMade = touched ? ed.getProject().clips.filter((c) => c.aiBatch === runId).length : 0
      patch(m => ({ ...m, text, status, elapsedMs: Date.now() - (m.startedAt ?? Date.now()), changes: touched ? { clips: clipsMade, markers: 0 } : undefined, decision: touched ? 'pending' : undefined }))
    }
    try {
      const outcome = await runAgent({
        prompt, history, model, ed, runId, selection:selectionOnly ? [...ed.selection] : undefined, signal: controller.signal,
        onEvent: (event: { type: string; id?: string; name?: string; ok?: boolean; summary?: string }) => {
          if (event.type === 'tool_start') patch(m => ({ ...m, tools: [...(m.tools ?? []), { id: event.id!, name: event.name!, status: 'running', summary: '' }] }))
          if (event.type === 'tool_end') patch(m => ({ ...m, tools: (m.tools ?? []).map(t => t.id === event.id ? { ...t, status: event.ok ? 'ok' : 'error', summary: event.summary ?? '' } : t) }))
        },
      })
      finish(outcome.text, 'done')
    } catch (error) {
      finish(controller.signal.aborted ? 'Execução interrompida. O que já foi aplicado continua na timeline e pode ser revertido.' : error instanceof Error ? error.message : 'Falha no copiloto.', controller.signal.aborted ? 'stopped' : 'done')
    } finally { requestRef.current = null; setBusy(false) }
  }

  const stop = () => requestRef.current?.abort()

  const decide = (msg: Msg, d: Decision) => {
    if (!msg.batchId) return
    if (d === 'accepted') ed.resolveBatch(msg.batchId, 'accepted')
    else if (!ed.revertRun(msg.batchId)) ed.resolveBatch(msg.batchId, d === 'rejected' ? 'rejected' : 'undone')
    setMessages((ms) => ms.map((m) => (m.id === msg.id ? { ...m, decision: d } : m)))
  }

  const reset = () => {
    if (busy) stop()
    setMessages([])
    setInput('')
    setAttach([])
  }

  const restore = (title: string) => {
    if (busy) stop()
    setMessages([
      { id: uid('m'), role: 'user', text: title },
      { id: uid('m'), role: 'assistant', status: 'done', text: `Conversa restaurada: **${title}**.\n\nO histórico completo e as alterações anteriores já estão aplicadas ao projeto. Continue daqui ou peça um novo ajuste.`, model },
    ])
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const names: string[] = []
    const raw = e.dataTransfer.getData('application/x-editup-items')
    if (raw) {
      try {
        names.push(...(JSON.parse(raw) as { name: string }[]).map((i) => i.name))
      } catch {
        /* ignorado */
      }
    }
    names.push(...Array.from(e.dataTransfer.files).map((f) => f.name))
    setAttach((a) => [...new Set([...a, ...names])])
  }

  const engineInfo = ENGINES[engine]
  const empty = messages.length === 0

  const legacy = useMemo(() => toLegacy({name:ed.projectName,aspect:ed.aspect,clips:ed.clips,tracks:ed.tracks}), [ed.projectName,ed.aspect,ed.clips,ed.tracks])
  return (
    <section aria-label="Copiloto de IA" className="flex h-full min-w-0 flex-col bg-panel">
      <PanelHeader title="Copiloto" icon={Sparkles}>
        <Dropdown
          label="Histórico de conversas"
          alignRight
          className="w-64"
          triggerClassName="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          trigger={() => <History className="size-3.5" aria-hidden />}
        >
          {(close) => (
            <div>
              <div className="px-2 pt-1.5 pb-1 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">Conversas recentes</div>
              <p className="px-2 py-2 text-[11px] text-muted-foreground">Nenhuma conversa salva.</p>
            </div>
          )}
        </Dropdown>
        <IconButton icon={MessageSquarePlus} label="Nova conversa" onClick={reset} />
        <IconButton icon={PanelRightClose} label="Recolher copiloto" onClick={() => ed.set({ copOpen: false })} />
      </PanelHeader>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
        }}
        className="min-h-0 flex-1 overflow-auto"
      >
        {empty ? (
          <div className="flex flex-col gap-4 p-3">
            <div className="flex flex-col items-center gap-2 px-4 pt-6 pb-1 text-center">
              <span className="flex size-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
                <Sparkles className="size-5" aria-hidden />
              </span>
              <h3 className="text-[14px] font-semibold text-balance">Como posso ajudar na edição?</h3>
              <p className="text-[11px] text-muted-foreground text-pretty">Peça formatos, cortes e ajustes. Os pedidos são classificados pela OpenAI.</p>
            </div>
            <ul className="grid gap-1.5">
              {SHORTCUTS.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => send(s.prompt, s.id)}
                    className="group flex w-full items-center gap-2.5 rounded-lg border border-border bg-raised/50 px-3 py-2 text-left transition-colors hover:border-primary/50 hover:bg-raised"
                  >
                    <s.icon className="size-4 shrink-0 text-primary" aria-hidden />
                    <span className="flex-1 text-[12px] font-medium">{s.label}</span>
                    <ChevronRight className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ol className="flex flex-col gap-4 p-3">
            {messages.map((m) => (
              <li key={m.id}>{m.role === 'user' ? <UserBubble msg={m} /> : <AssistantMessage msg={m} onToggle={() => setMessages((ms) => ms.map((x) => (x.id === m.id ? { ...x, processOpen: !x.processOpen } : x)))} onDecide={(d) => decide(m, d)} onCode={() => ed.set({ inspOpen: true, inspTab: 'code' })} />}</li>
            ))}
          </ol>
        )}
      </div>

      <div className="shrink-0 p-2.5 pt-0">
        {!empty && (
          <div className="mb-2 flex gap-1 overflow-x-auto pb-1" role="group" aria-label="Atalhos">
            {SHORTCUTS.map((s) => (
              <button key={s.id} type="button" disabled={busy} onClick={() => send(s.prompt, s.id)} className="flex h-6 shrink-0 items-center gap-1 rounded-full border border-border bg-raised/60 px-2 text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground disabled:opacity-40">
                <s.icon className="size-3" aria-hidden /> {s.label}
              </button>
            ))}
          </div>
        )}
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className={cn('rounded-xl border bg-raised transition-colors focus-within:border-primary/60', dragOver ? 'border-primary bg-primary/10' : 'border-border-strong')}
        >
          {attach.length > 0 && (
            <ul className="flex flex-wrap gap-1 px-2.5 pt-2">
              {attach.map((a) => (
                <li key={a} className="flex max-w-full items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-[11px]">
                  <Paperclip className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="truncate">{a}</span>
                  <button type="button" aria-label={`Remover ${a}`} onClick={() => setAttach((s) => s.filter((x) => x !== a))} className="text-muted-foreground hover:text-foreground">
                    <X className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {(ed.selection.length > 0 || selectionOnly) && <label className="flex items-center gap-2 px-3 pt-2 text-[11px]">
            <input type="checkbox" checked={selectionOnly} onChange={e => setSelectionOnly(e.target.checked)} />
            Ajustar somente os clipes selecionados ({ed.selection.length})
          </label>}
          <textarea
            ref={area}
            rows={1}
            value={input}
            aria-label="Mensagem para o copiloto"
            placeholder={dragOver ? 'Solte para anexar…' : 'Descreva a edição que você quer…'}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault()
                send(input)
              }
            }}
            className="block max-h-36 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-[12px] outline-none placeholder:text-muted-foreground/70"
          />
          <div className="flex items-center gap-1 px-1.5 pb-1.5">
            <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => e.target.files && setAttach((a) => [...new Set([...a, ...Array.from(e.target.files!).map((f) => f.name)])])} />
            <IconButton icon={Paperclip} label="Anexar arquivos" onClick={() => fileInput.current?.click()} />
            <Dropdown
              up
              label="Motor de IA"
              className="w-64"
              triggerClassName="flex h-6 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
              trigger={(open) => (
                <>
                  <span className={cn('size-1.5 rounded-full', engine === 'local' ? 'bg-ai' : 'bg-primary')} aria-hidden />
                  <span className="max-w-28 truncate">{model}</span>
                  <ChevronDown className={cn('size-3 transition-transform', open && 'rotate-180')} aria-hidden />
                </>
              )}
            >
              {(close) => (
                <div>
                  {(Object.keys(ENGINES) as EngineId[]).map((id) => (
                    <div key={id}>
                      <div className="flex items-center gap-1.5 px-2 pt-1.5 pb-1 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                        {(() => {
                          const I = ENGINES[id].icon
                          return <I className="size-3" aria-hidden />
                        })()}
                        {ENGINES[id].label}
                        {id === 'local' && <span className="ml-auto flex items-center gap-1 normal-case"><span className="size-1.5 rounded-full bg-ai" />conectado</span>}
                      </div>
                      <MenuList
                        onClose={close}
                        items={ENGINES[id].models.map((mname) => ({
                          label: mname,
                          checked: engine === id && model === mname,
                          onSelect: () => {
                            setEngine(id)
                            ed.set({ aiModel: mname })
                          },
                        }))}
                      />
                    </div>
                  ))}
                  <div className="mt-1 border-t border-border px-2 py-1.5 text-[10px] text-muted-foreground">
                    {engine === 'local' ? 'Ollama em localhost:11434 — nada sai do seu computador.' : 'Usa a chave de API configurada nas configurações.'}
                  </div>
                </div>
              )}
            </Dropdown>
            <span className="hidden text-[10px] text-muted-foreground @sm:inline">{engineInfo.label}</span>
            <div className="flex-1" />
            {busy ? (
              <button type="button" onClick={stop} aria-label="Parar geração" className="flex size-7 items-center justify-center rounded-lg bg-foreground text-background transition-transform active:scale-95">
                <Square className="size-3 fill-current" aria-hidden />
              </button>
            ) : (
              <button type="button" onClick={() => send(input)} disabled={!input.trim()} aria-label="Enviar mensagem" className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground transition-all hover:bg-primary/85 active:scale-95 disabled:bg-accent disabled:text-muted-foreground">
                <ArrowUp className="size-4" aria-hidden />
              </button>
            )}
          </div>
        </div>
        <p className="mt-1.5 px-1 text-center text-[10px] text-muted-foreground">Enter envia · Shift+Enter quebra linha · arraste mídia da biblioteca para anexar</p>
      </div>
      {workflow && <EditingWorkflow initial={{id:workflow}} project={legacy} assets={legacyAssets(ed.media)}
        onClose={() => setWorkflow(null)} onApply={(base: unknown, next: {clips:Array<Record<string,any>>}, mapFrame: (frame: number) => number) => {
          if (base !== legacy) return false
          ed.mutate(() => fromLegacy(next, ed.clips, ed.tracks))
          playback.setT(mapFrame(Math.round(playback.getT() * 30)) / 30)
          setWorkflow(null)
          return true
        }} />}
    </section>
  )
}

/* ---------------- Mensagens ---------------- */

function UserBubble({ msg }: { msg: Msg }) {
  return (
    <div className="flex flex-col items-end gap-1">
      {msg.attachments && msg.attachments.length > 0 && (
        <div className="flex flex-wrap justify-end gap-1">
          {msg.attachments.map((a) => (
            <span key={a} className="flex items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-[11px]">
              <Paperclip className="size-3 text-muted-foreground" aria-hidden /> {a}
            </span>
          ))}
        </div>
      )}
      <div className="max-w-[92%] rounded-2xl rounded-br-md bg-primary/15 px-3 py-2 text-[12px] leading-relaxed text-foreground select-text">{msg.text}</div>
    </div>
  )
}

function AssistantMessage({ msg, onToggle, onDecide, onCode }: { msg: Msg; onToggle: () => void; onDecide: (d: Decision) => void; onCode: () => void }) {
  const running = msg.status === 'running'
  const streaming = msg.status === 'streaming'
  const doneSteps = msg.steps?.filter((s) => s.elapsed >= s.dur).length ?? 0
  const total = useMemo(() => msg.steps?.reduce((a, s) => a + s.dur, 0) ?? 0, [msg.steps])
  return (
    <div className="flex gap-2">
      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary">
        <Sparkles className="size-3" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {msg.steps && (
          <div className="rounded-lg border border-border bg-background/40">
            <button type="button" onClick={onToggle} aria-expanded={msg.processOpen} className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-ring">
              {running ? <Loader2 className="size-3 animate-spin text-primary" aria-hidden /> : <Check className="size-3 text-ai" aria-hidden />}
              <span className={cn('flex-1 truncate font-medium', running && 'eu-shimmer')}>
                {running ? (msg.steps[Math.min(doneSteps, msg.steps.length - 1)]?.label ?? 'Pensando…') : msg.status === 'stopped' ? 'Interrompido' : `Concluído em ${fmtSec(msg.elapsedMs ?? total)}`}
              </span>
              <span className="text-muted-foreground">
                {doneSteps}/{msg.steps.length} etapas
              </span>
              <ChevronDown className={cn('size-3 text-muted-foreground transition-transform', !msg.processOpen && '-rotate-90')} aria-hidden />
            </button>
            {msg.processOpen && (
              <ol className="flex flex-col gap-1.5 border-t border-border px-2.5 py-2">
                {msg.steps.map((s, i) => {
                  const done = s.elapsed >= s.dur
                  const active = !done && i === doneSteps && running
                  return (
                    <li key={s.id} className="flex gap-2">
                      <span className="mt-0.5 shrink-0">{done ? <Check className="size-3 text-ai" aria-hidden /> : active ? <Loader2 className="size-3 animate-spin text-primary" aria-hidden /> : <CircleDashed className="size-3 text-muted-foreground/50" aria-hidden />}</span>
                      <div className="min-w-0 flex-1">
                        <div className={cn('text-[11px]', done ? 'text-foreground/80' : active ? 'text-foreground' : 'text-muted-foreground/60')}>
                          {s.label}
                          {done && <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">{fmtSec(s.dur)}</span>}
                        </div>
                        {(done || active) && (
                          <ul className="mt-0.5 flex flex-col gap-px border-l border-border pl-2 font-mono text-[10px] text-muted-foreground">
                            {s.detail.map((d, j) => (
                              <li key={j} className="truncate">
                                {d}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        )}

        {msg.tools && (msg.tools.length > 0 || running) && (
          <div className="rounded-lg border border-border bg-background/40">
            <button type="button" onClick={onToggle} aria-expanded={msg.processOpen} className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-ring">
              {running ? <Loader2 className="size-3 animate-spin text-primary" aria-hidden /> : <Check className="size-3 text-ai" aria-hidden />}
              <span className={cn('flex-1 truncate font-medium', running && 'eu-shimmer')}>
                {running ? (msg.tools.length ? TOOL_LABELS[msg.tools[msg.tools.length - 1].name] ?? msg.tools[msg.tools.length - 1].name : 'Pensando…') : msg.status === 'stopped' ? 'Interrompido' : `Concluído em ${fmtSec(msg.elapsedMs ?? 0)}`}
              </span>
              <span className="text-muted-foreground">{msg.tools.length} {msg.tools.length === 1 ? 'passo' : 'passos'}</span>
              <ChevronDown className={cn('size-3 text-muted-foreground transition-transform', !msg.processOpen && '-rotate-90')} aria-hidden />
            </button>
            {msg.processOpen && msg.tools.length > 0 && (
              <ol className="flex flex-col gap-1 border-t border-border px-2.5 py-2">
                {msg.tools.map((t) => (
                  <li key={t.id} className="flex gap-2 text-[11px]">
                    <span className="mt-0.5 shrink-0">
                      {t.status === 'running' ? <Loader2 className="size-3 animate-spin text-primary" aria-hidden /> : t.status === 'ok' ? <Check className="size-3 text-ai" aria-hidden /> : <X className="size-3 text-destructive" aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn(t.status === 'error' ? 'text-destructive' : 'text-foreground/80')}>{TOOL_LABELS[t.name] ?? t.name}</span>
                      {t.summary && <span className="ml-1.5 font-mono text-[10px] break-words text-muted-foreground">{t.summary}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        {(msg.text || streaming) && (
          <div>
            <Markdown text={msg.text} />
            {streaming && <span className="eu-caret" aria-hidden />}
          </div>
        )}

        {msg.changes && msg.status !== 'running' && (streaming || msg.status === 'done' || msg.status === 'stopped') && (
          <div className={cn('rounded-lg border p-2.5', msg.decision === 'pending' ? 'border-ai/40 bg-ai/10' : 'border-border bg-background/40')}>
            <div className="flex items-center gap-2 text-[11px]">
              <span className={cn('size-1.5 rounded-full', msg.decision === 'pending' ? 'bg-ai' : msg.decision === 'accepted' ? 'bg-ai/60' : 'bg-muted-foreground')} aria-hidden />
              <span className="flex-1 font-medium">
                {msg.decision === 'pending' && 'Alterações aguardando revisão'}
                {msg.decision === 'accepted' && 'Alterações aceitas'}
                {(msg.decision === 'rejected' || msg.decision === 'undone') && 'Alterações revertidas'}
              </span>
              <span className="font-mono text-muted-foreground">
                +{msg.changes.clips} clipes{msg.changes.markers > 0 && ` · +${msg.changes.markers} marc.`}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              {msg.decision === 'pending' && (
                <>
                  <button type="button" onClick={() => onDecide('accepted')} className="flex h-6 items-center gap-1 rounded-md bg-ai px-2.5 text-[11px] font-semibold text-black hover:bg-ai/85">
                    <Check className="size-3" aria-hidden /> Aceitar
                  </button>
                  <button type="button" onClick={() => onDecide('rejected')} className="flex h-6 items-center gap-1 rounded-md border border-border-strong px-2.5 text-[11px] font-medium hover:bg-accent">
                    <X className="size-3" aria-hidden /> Rejeitar
                  </button>
                </>
              )}
              {msg.decision === 'accepted' && (
                <button type="button" onClick={() => onDecide('undone')} className="flex h-6 items-center gap-1 rounded-md border border-border-strong px-2.5 text-[11px] font-medium hover:bg-accent">
                  <Undo2 className="size-3" aria-hidden /> Desfazer
                </button>
              )}
              <button type="button" onClick={onCode} className="ml-auto flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground">
                <Code2 className="size-3" aria-hidden /> Ver código
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
