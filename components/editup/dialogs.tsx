'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Cloud,
  Cpu,
  Download,
  FileVideo,
  FolderOpen,
  FolderKanban,
  HardDrive,
  Keyboard,
  Loader2,
  Palette,
  Plus,
  Server,
  Settings2,
  SwatchBook,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { useEditor } from '@/lib/editup/store'
import { ASPECTS, fmtTime } from '@/lib/editup/types'
import { exportStudio } from '@/lib/editup/export'
import { addStudio, type SavedStudio } from '@/lib/editup/persistence'
import { parseTimeline, prepareTimelineProject } from '@/lib/ai-first/bridge-import.mjs'
import {parseRenderResult, verifyRenderFile} from '@/lib/ai-first/result-preview.mjs'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { Field, Kbd, Modal, NativeSelect, Segmented, inputClass } from './ui-kit'

/* ---------------- Exportação ---------------- */

const FORMATS = [
  { value: 'mp4-h264', label: 'MP4 · H.264', mbps: 12, ext: 'mp4' },
  { value: 'mp4-h265', label: 'MP4 · H.265 (HEVC)', mbps: 7, ext: 'mp4' },
  { value: 'mov-prores', label: 'MOV · ProRes 422', mbps: 110, ext: 'mov' },
  { value: 'webm-vp9', label: 'WebM · VP9', mbps: 6, ext: 'webm' },
  { value: 'gif', label: 'GIF animado', mbps: 3, ext: 'gif' },
]

export function ExportDialog() {
  const ed = useEditor()
  const [format, setFormat] = useState('mp4-h264')
  const [scale, setScale] = useState('100')
  const [fps, setFps] = useState(String(ed.fps))
  const [quality, setQuality] = useState(70)
  const [range, setRange] = useState<'all' | 'sel'>('all')
  const [audio, setAudio] = useState(true)
  const [dest, setDest] = useState('~/Movies/EditUp')
  const [phase, setPhase] = useState<'config' | 'rendering' | 'done'>('config')
  const [progress, setProgress] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  const f = FORMATS.find((x) => x.value === format)!
  const seconds = range === 'sel' && ed.selectedClips.length ? Math.max(...ed.selectedClips.map((c) => c.start + c.duration)) - Math.min(...ed.selectedClips.map((c) => c.start)) : ed.duration
  const w = Math.round((ed.dims.w * +scale) / 100 / 2) * 2
  const h = Math.round((ed.dims.h * +scale) / 100 / 2) * 2
  const mbps = f.mbps * (0.4 + (quality / 100) * 0.9) * ((w * h) / (1920 * 1080))
  const sizeMb = (mbps * seconds) / 8 + (audio ? seconds * 0.024 : 0)
  const fileName = `${ed.projectName.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '')}.${f.ext}`

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current)
  }, [])

  const [exportError, setExportError] = useState('')
  const start = async () => {
    setExportError(''); setPhase('rendering')
    try {
      if (format !== 'mp4-h264' || scale !== '100' || Number(fps) !== ed.fps || range !== 'all') throw Error('O render atual exporta o projeto inteiro em MP4 H.264, resolução e FPS originais.')
      await exportStudio({ aspect: ed.aspect, fps: ed.fps, width: ed.dims.w, height: ed.dims.h, clips: ed.clips, tracks: ed.tracks, media: ed.media, name: ed.projectName })
      setPhase('done')
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Falha na exportação.')
      setPhase('config')
    }
  }
  const cancel = () => setPhase('config')

  const eta = Math.max(0, Math.round(((100 - progress) / 100) * (seconds / 3)))

  return (
    <Modal
      title="Exportar vídeo"
      description={`${ed.projectName}`}
      icon={Download}
      onClose={() => ed.set({ dialog: null })}
      className="max-w-xl"
      footer={
        phase === 'config' ? (
          <>
            <span className="mr-auto text-[11px] text-muted-foreground">
              ≈ <span className="font-mono text-foreground">{sizeMb < 1000 ? `${sizeMb.toFixed(0)} MB` : `${(sizeMb / 1000).toFixed(1)} GB`}</span> · {fmtTime(seconds, ed.fps)}
            </span>
            <button type="button" onClick={() => ed.set({ dialog: null })} className="h-8 rounded-md px-3 text-[12px] hover:bg-accent">
              Cancelar
            </button>
            <button type="button" onClick={start} className="flex h-8 items-center gap-1.5 rounded-md bg-primary px-4 text-[12px] font-semibold text-primary-foreground hover:bg-primary/85">
              <Download className="size-3.5" aria-hidden /> Iniciar exportação
            </button>
          </>
        ) : phase === 'rendering' ? (
          <button type="button" onClick={cancel} className="ml-auto h-8 rounded-md border border-border-strong px-3 text-[12px] hover:bg-accent">
            Cancelar renderização
          </button>
        ) : (
          <>
            <button type="button" className="mr-auto flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] hover:bg-accent">
              <FolderOpen className="size-3.5" aria-hidden /> Mostrar na pasta
            </button>
            <button type="button" onClick={() => ed.set({ dialog: null })} className="h-8 rounded-md bg-primary px-4 text-[12px] font-semibold text-primary-foreground hover:bg-primary/85">
              Concluir
            </button>
          </>
        )
      }
    >
      {exportError && <p role="alert" className="px-4 pt-3 text-xs text-destructive">{exportError}</p>}
      {phase === 'config' && (
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          <Field label="Formato">
            <NativeSelect value={format} onChange={setFormat} options={[{value:'mp4-h264',label:'MP4 · H.264'}]} />
          </Field>
          <Field label="Intervalo">
            <Segmented value={range} onChange={setRange} size="md" options={[{ value: 'all', label: 'Projeto inteiro' }]} className="w-fit" />
          </Field>
          <Field label={`Resolução — ${w}×${h}`}>
            <NativeSelect value={scale} onChange={setScale} options={[{ value: '100', label: `Original (${ed.dims.w}×${ed.dims.h})` }]} />
          </Field>
          <Field label="Taxa de quadros">
            <NativeSelect value={fps} onChange={setFps} options={[{value:String(ed.fps),label:`${ed.fps} fps`}]} />
          </Field>
          <p className="text-[11px] text-muted-foreground sm:col-span-2">O MP4 H.264 compõe vídeo, áudio, legendas e motion da timeline. O preview e a exportação exigem codecs compatíveis com o navegador; HEVC/H.265 deve ser convertido para H.264 antes da edição.</p>
        </div>
      )}
      {phase === 'rendering' && <div className="flex items-center gap-2 p-6 text-sm"><Loader2 className="size-4 animate-spin" /> Processando MP4 com FFmpeg…</div>}
      {phase === 'done' && (
        <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-ai/15 text-ai">
            <Check className="size-5" aria-hidden />
          </span>
          <p className="text-[13px] font-semibold">Exportação concluída</p>
          <p className="font-mono text-[11px] text-muted-foreground">
            O download do MP4 foi iniciado.
          </p>
        </div>
      )}
    </Modal>
  )
}

/* ---------------- Projetos ---------------- */

function TimelineImport({onImported}: {onImported: (row: SavedStudio) => void}) {
  const [timeline, setTimeline] = useState<ReturnType<typeof parseTimeline> | null>(null)
  const [selected, setSelected] = useState(new Map<string, File>())
  const [busy, setBusy] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const abort = useRef<AbortController | null>(null)
  const generation = useRef(0)
  useEffect(() => () => abort.current?.abort(), [])

  const readTimeline = async (file?: File) => {
    const current = ++generation.current
    setTimeline(null); setSelected(new Map()); setError(''); setStatus('')
    if (!file) return
    if (file.size > 2_000_000) { setError('O arquivo timeline.json excede o limite de 2 MB.'); return }
    try { const parsed = parseTimeline(await file.text()); if (current === generation.current) setTimeline(parsed) }
    catch (error) { if (current === generation.current) setError(error instanceof Error ? error.message : 'Timeline inválida.') }
  }
  const create = async () => {
    if (!timeline || busy || abort.current || selected.size !== timeline.assets.length) return
    const controller = new AbortController()
    abort.current = controller
    setBusy(true); setError(''); setStatus('Verificando os arquivos originais…')
    try {
      const data = await prepareTimelineProject(timeline, selected, {
        signal:controller.signal,
        onProgress:({assetId,phase}: {assetId:string;phase:string}) => setStatus(`${assetId}: ${phase === 'hash' ? 'verificando SHA-256' : 'lendo metadados'}…`),
      })
      controller.signal.throwIfAborted()
      const row = { ...data, id:`bridge_${crypto.randomUUID()}`, date:Date.now() } as SavedStudio
      setCommitting(true); setStatus('Salvando um novo projeto local…')
      await addStudio(row)
      if (!controller.signal.aborted) {
        onImported(row)
        setStatus('Projeto separado salvo. Seu projeto atual está intacto. Abra-o na lista abaixo para revisar.')
        setTimeline(null); setSelected(new Map())
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível importar a timeline.')
      else setStatus('Importação cancelada.')
    } finally { if (abort.current === controller) abort.current = null; setBusy(false); setCommitting(false) }
  }
  return (
    <details className="mb-5 rounded-lg border border-border p-3">
      <summary className="cursor-pointer text-[12px] font-semibold">Importar timeline AI-first</summary>
      <div className="mt-3 space-y-2">
        <p className="text-[11px] text-muted-foreground">Carregue o timeline.json do job e revincule os vídeos originais. Um projeto novo será salvo neste navegador, sem alterar o atual.</p>
        <label className="block space-y-1 text-[11px]">
          <span>Arquivo timeline.json</span>
          <input aria-label="Arquivo timeline.json" type="file" accept=".json,application/json" disabled={busy} onChange={e => void readTimeline(e.currentTarget.files?.[0])} className="block w-full text-[11px]" />
        </label>
        {timeline && <>
          <p className="text-[11px] text-muted-foreground">{timeline.projectId} · revisão {timeline.revision} · {timeline.format.width}×{timeline.format.height} · {timeline.format.fps} fps</p>
          <div className="max-h-48 space-y-2 overflow-y-auto">
            {timeline.assets.map((asset: {id:string;path:string}) => (
              <label key={asset.id} className="block space-y-1 text-[11px]">
                <span className="block break-all"><strong>{asset.id}</strong> — {asset.path.split('/').at(-1)}</span>
                <input aria-label={`Vídeo original para ${asset.id}`} type="file" accept=".mp4,.mov,.m4v,.webm,.mkv" disabled={busy} onChange={e => {
                  const file = e.currentTarget.files?.[0]
                  setSelected(old => { const next = new Map(old); file ? next.set(asset.id,file) : next.delete(asset.id); return next })
                  setError('')
                }} className="block w-full text-[11px]" />
              </label>
            ))}
          </div>
          <p className="text-[10px] text-muted-foreground">A importação verifica o hash dos originais. O preview exige codecs compatíveis com o navegador; exportações manuais continuam sujeitas aos limites do renderer web.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy || selected.size !== timeline.assets.length} onClick={() => void create()} className="rounded-md bg-primary px-3 py-2 text-[11px] font-semibold text-primary-foreground disabled:opacity-50">Criar projeto de revisão</button>
            {busy && !committing && <button type="button" onClick={() => abort.current?.abort()} className="rounded-md border border-border px-2 text-[11px]">Cancelar</button>}
          </div>
        </>}
        {status && <p aria-live="polite" className="text-[11px] text-muted-foreground">{status}</p>}
        {error && <p role="alert" className="break-words text-[11px] text-destructive">{error}</p>}
      </div>
    </details>
  )
}

function RenderPreview() {
  const [result, setResult] = useState<ReturnType<typeof parseRenderResult> | null>(null)
  const [url, setUrl] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const version = useRef(0)
  useEffect(() => () => {version.current++}, [])
  useEffect(() => () => {if (url) URL.revokeObjectURL(url)}, [url])
  async function loadResult(file?: File) {
    const current=++version.current; setResult(null); setUrl(''); setMessage(''); setBusy(false)
    if (!file) return
    if (file.size > 100000) {setMessage('Arquivo de resultado muito grande.');return}
    try {const parsed=parseRenderResult(await file.text()); if(current===version.current)setResult(parsed)}
    catch(e) {if(current===version.current)setMessage(e instanceof Error ? e.message : 'Resultado inválido.')}
  }
  async function loadVideo(file?: File) {
    const current=++version.current
    setUrl(''); setMessage('')
    if (!file || !result) return
    setBusy(true)
    try {
      await verifyRenderFile(result,file)
      if(current===version.current) setUrl(URL.createObjectURL(file))
    } catch(e) {if(current===version.current)setMessage(e instanceof Error?e.message:'Não foi possível validar o vídeo.')}
    finally {if(current===version.current)setBusy(false)}
  }
  return <details className="mb-5 rounded-lg border border-border p-3">
    <summary className="cursor-pointer text-[12px] font-semibold">Assistir resultado AI-first</summary>
    <div className="mt-3 space-y-3 text-xs">
      <p className="text-muted-foreground">Selecione o result.json e o MP4 gerados pelo motor local. O arquivo será verificado antes da reprodução.</p>
      <label className="block">Resultado do job<input className="mt-1 block w-full" type="file" accept=".json,application/json" onChange={e=>void loadResult(e.currentTarget.files?.[0])}/></label>
      {result && <><p>Job {result.jobId}{result.needsVisualReview ? ' · revisão visual recomendada' : ''}</p><label className="block">Vídeo renderizado<input className="mt-1 block w-full" type="file" accept="video/mp4,.mp4" disabled={busy} onChange={e=>void loadVideo(e.currentTarget.files?.[0])}/></label></>}
      {busy && <p role="status">Verificando arquivo…</p>}
      {message && <p role="alert" className="text-destructive">{message}</p>}
      {url && <video controls src={url} className="max-h-80 w-full rounded bg-black"/>}
    </div>
  </details>
}

export function ProjectsDialog() {
  const ed = useEditor()
  const [rows, setRows] = useState<SavedStudio[]>([])
  const [error, setError] = useState('')
  useEffect(() => { ed.projects().then(setRows).catch(() => setError('Não foi possível ler os projetos salvos.')) }, [])
  return (
    <Modal title="Projetos" description="Abra um projeto recente ou comece um novo" icon={FolderKanban} onClose={() => ed.set({ dialog: null })} className="max-w-3xl">
      <div className="p-4">
        <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Novo projeto</h3>
        <div className="mb-5 flex flex-wrap gap-2">
          {ASPECTS.filter((a) => a.id !== 'custom').map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => {
                if (ed.dirty && !window.confirm('Há alterações não salvas. Criar outro projeto e descartar as alterações atuais?')) return
                ed.newProject(a.id)
              }}
              className="group flex w-28 flex-col items-center gap-2 rounded-lg border border-border bg-background/40 px-3 py-3 transition-colors hover:border-primary/60 hover:bg-raised"
            >
              <span className="flex h-10 items-center">
                <span className="block rounded-[3px] border-2 border-muted-foreground/70 group-hover:border-primary" style={{ width: a.w >= a.h ? 40 : (40 * a.w) / a.h, height: a.w >= a.h ? (40 * a.h) / a.w : 40 }} />
              </span>
              <span className="text-[12px] font-medium">{a.label}</span>
              <span className="-mt-1.5 text-[10px] text-muted-foreground">{a.hint}</span>
            </button>
          ))}
        </div>
        <RenderPreview />
        <TimelineImport onImported={row => setRows(old => [...old, row])} />
        <div className="mb-3 flex items-center justify-between"><h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Salvos neste navegador</h3><a href="/legacy" className="text-[11px] text-primary underline">Abrir projetos da versão anterior</a></div>
        {error && <p role="alert" className="mb-3 text-destructive">{error}</p>}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[...rows].sort((a,b) => b.date-a.date).map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => {
                  if (ed.dirty && !window.confirm('Há alterações não salvas. Abrir outro projeto e descartar as alterações atuais?')) return
                  ed.openProject(p.id).catch(() => setError('Não foi possível abrir o projeto.'))
                }}
                className="group w-full overflow-hidden rounded-lg border border-border bg-background/40 text-left transition-colors hover:border-primary/60"
              >
                <div className="relative aspect-video overflow-hidden bg-black">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <FileVideo className="absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 text-muted-foreground" />
                  <span className="absolute top-1.5 left-1.5 rounded bg-black/75 px-1 font-mono text-[10px] text-white">{p.aspect}</span>
                  <span className="absolute right-1.5 bottom-1.5 rounded bg-black/75 px-1 font-mono text-[10px] text-white">{fmtTime(Math.max(0, ...p.clips.map(c => c.start + c.duration)))}</span>
                </div>
                <div className="p-2.5">
                  <div className="truncate text-[12px] font-medium">{p.name}</div>
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <FileVideo className="size-3" aria-hidden /> salvo {new Date(p.date).toLocaleString('pt-BR')}
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}
