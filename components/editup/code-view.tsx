'use client'

import { useMemo, useState } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Copy, FileCode2, FileJson, Pencil, Eye } from 'lucide-react'
import { useEditor } from '@/lib/editup/store'
import type { Clip } from '@/lib/editup/types'
import { cn } from '@/lib/utils'
import { IconButton } from './ui-kit'

interface Line {
  text: string
  ai?: boolean
}

const BRAND_TS = `import type { Hex } from './types'

export const brand = {
  name: 'Aurora Café',
  primary: '#a99bf5' as Hex,
  accent: '#5ed6a4' as Hex,
  background: 12 as Hex,
  fonts: { heading: 'Geist', body: 'Geist' },
}

export const lowerThird = {
  durationInSeconds: 5,
  easing: 'ease-out',
}`

function sec(frames: number, fps: number) {
  return (frames / fps).toFixed(2)
}

function buildComposition(clips: Clip[], tracks: { id: string; short: string }[], fps: number, w: number, h: number): Line[] {
  const L: Line[] = []
  const push = (text: string, ai?: boolean) => L.push({ text, ai })
  push("import { AbsoluteFill, Sequence, Audio, OffthreadVideo, staticFile } from 'remotion'")
  push("import { Caption, MotionTitle, Grade } from './components'")
  push('')
  push(`export const COMPOSITION = { id: 'Main', width: ${w}, height: ${h}, fps: ${fps} }`)
  push('')
  push('export const Main = () => (')
  push("  <AbsoluteFill style={{ backgroundColor: '#000' }}>")
  const order = [...tracks].reverse()
  for (const tr of order) {
    const list = clips.filter((c) => c.trackId === tr.id).sort((a, b) => a.start - b.start)
    if (!list.length) continue
    push(`    {/* ${tr.short} */}`)
    for (const c of list) {
      const from = Math.round(c.start * fps)
      const dur = Math.max(1, Math.round(c.duration * fps))
      const ai = c.ai === 'pending'
      push(`    <Sequence from={${from}} durationInFrames={${dur}}>`, ai)
      const file = c.name.replace(/'/g, '')
      if (c.kind === 'video') push(`      <OffthreadVideo src={staticFile('${file}')}${c.offset ? ` startFrom={${Math.round(c.offset * fps)}}` : ''}${c.props.speed !== 1 ? ` playbackRate={${c.props.speed}}` : ''} />`, ai)
      else if (c.kind === 'audio') push(`      <Audio src={staticFile('${file}')} volume={${(Math.pow(10, c.props.volume / 20)).toFixed(2)}} />`, ai)
      else if (c.kind === 'subtitle') push(`      <Caption text={${JSON.stringify(c.text ?? c.name)}} size={${c.props.fontSize}} />`, ai)
      else if (c.kind === 'motion') push(`      <MotionTitle text={${JSON.stringify((c.text ?? c.name).replace(/\n/g, ' · '))}} in="${c.props.animIn}" easing="${c.props.easing}" />`, ai)
      else push(`      <Grade name="${c.name}" intensity={${c.props.intensity / 100}} />`, ai)
      push('    </Sequence>', ai)
    }
  }
  push('  </AbsoluteFill>')
  push(')')
  return L.map((l) => ({ ...l }))
}

function buildJson(clips: Clip[]): Line[] {
  const text = JSON.stringify(
    clips.map((c) => ({ id: c.id, track: c.trackId, kind: c.kind, name: c.name, start: +c.start.toFixed(2), duration: +c.duration.toFixed(2), keyframes: c.keyframes.length })),
    null,
    2,
  )
  const ids = new Map(clips.map((c) => [c.id, c.ai === 'pending']))
  let cur = false
  return text.split('\n').map((t) => {
    const m = t.match(/"id": "([^"]+)"/)
    if (m) cur = ids.get(m[1]) ?? false
    return { text: t, ai: cur && /^\s{2,}/.test(t) }
  })
}

const TOKEN =
  /(\/\/.*$|\{\/\*.*?\*\/\})|('[^']*'|"[^"]*"|`[^`]*`)|\b(import|from|export|const|return|let|type|as)\b|(\b\d+(?:\.\d+)?\b)|(<\/?[A-Z][A-Za-z.]*|\/>|<\/?[A-Za-z]+(?=[\s>]))|(\b[A-Za-z_]\w*)(?=\()/g

function Highlighted({ text }: { text: string }) {
  const out: React.ReactNode[] = []
  let last = 0
  let m: RegExpExecArray | null
  TOKEN.lastIndex = 0
  while ((m = TOKEN.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const cls = m[1] ? 'text-muted-foreground/70 italic' : m[2] ? 'text-ai' : m[3] ? 'text-primary' : m[4] ? 'text-warn' : m[5] ? 'text-track-motion' : 'text-track-video'
    out.push(
      <span key={m.index} className={cls}>
        {m[0]}
      </span>,
    )
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return <>{out}</>
}

function checkBalance(src: string): string | null {
  const stack: string[] = []
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
  let inStr: string | null = null
  for (const ch of src) {
    if (inStr) {
      if (ch === inStr) inStr = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') inStr = ch
    else if ('([{'.includes(ch)) stack.push(ch)
    else if (pairs[ch]) if (stack.pop() !== pairs[ch]) return `Delimitador inesperado “${ch}”`
  }
  return stack.length ? `Delimitador “${stack[stack.length - 1]}” não foi fechado` : null
}

type FileId = 'Main.tsx' | 'timeline.json' | 'brand.ts'

export function CodeView() {
  const ed = useEditor()
  const [file, setFile] = useState<FileId>('Main.tsx')
  const [editing, setEditing] = useState(false)
  const [buffer, setBuffer] = useState('')
  const [copied, setCopied] = useState(false)

  const generated = useMemo<Line[]>(() => {
    if (file === 'Main.tsx') return buildComposition(ed.clips, ed.tracks, ed.fps, ed.dims.w, ed.dims.h)
    if (file === 'timeline.json') return buildJson(ed.clips)
    return BRAND_TS.split('\n').map((t) => ({ text: t }))
  }, [file, ed.clips, ed.tracks, ed.fps, ed.dims])

  const source = generated.map((l) => l.text).join('\n')
  const bufferError = editing ? checkBalance(buffer) : null
  const problems: { sev: 'error' | 'warn'; msg: string; line?: number }[] = []
  if (file === 'brand.ts') {
    problems.push({ sev: 'error', msg: "O tipo 'number' não é atribuível ao tipo 'Hex'.", line: 6 })
    problems.push({ sev: 'warn', msg: "'lowerThird' é exportado, mas nunca é importado.", line: 10 })
  }
  if (bufferError) problems.push({ sev: 'error', msg: bufferError })
  const errors = problems.filter((p) => p.sev === 'error').length
  const warns = problems.length - errors
  const aiLines = generated.filter((l) => l.ai).length

  const startEdit = () => {
    setBuffer(source)
    setEditing(true)
  }

  const copy = () => {
    navigator.clipboard?.writeText(editing ? buffer : source).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }

  const files: { id: FileId; icon: typeof FileCode2 }[] = [
    { id: 'Main.tsx', icon: FileCode2 },
    { id: 'timeline.json', icon: FileJson },
    { id: 'brand.ts', icon: FileCode2 },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center border-b border-border pr-1.5">
        <div role="tablist" aria-label="Arquivos" className="flex min-w-0 flex-1 overflow-x-auto">
          {files.map((f) => (
            <button
              key={f.id}
              role="tab"
              type="button"
              aria-selected={file === f.id}
              onClick={() => {
                setFile(f.id)
                setEditing(false)
              }}
              className={cn('flex h-8 shrink-0 items-center gap-1.5 border-r border-border px-2.5 font-mono text-[11px] outline-none', file === f.id ? 'bg-background text-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              <f.icon className="size-3" aria-hidden />
              {f.id}
              {f.id === 'brand.ts' && <span className="size-1.5 rounded-full bg-destructive" aria-label="Contém erros" />}
            </button>
          ))}
        </div>
        <IconButton icon={copied ? CheckCircle2 : Copy} label={copied ? 'Copiado' : 'Copiar'} onClick={copy} />
        <IconButton icon={editing ? Eye : Pencil} label={editing ? 'Visualizar' : 'Editar'} active={editing} onClick={() => (editing ? setEditing(false) : startEdit())} />
      </div>

      {aiLines > 0 && !editing && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-ai/30 bg-ai/10 px-2.5 py-1 text-[11px] text-ai">
          <span className="size-1.5 rounded-full bg-ai" aria-hidden /> {aiLines} linhas adicionadas pela IA aguardando revisão
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto bg-background/60 font-mono text-[11px] leading-[18px]">
        {editing ? (
          <textarea
            aria-label={`Editar ${file}`}
            value={buffer}
            spellCheck={false}
            onChange={(e) => setBuffer(e.target.value)}
            className="block size-full min-h-full resize-none bg-transparent p-2.5 whitespace-pre text-foreground outline-none"
            style={{ tabSize: 2 }}
          />
        ) : (
          <pre className="min-w-max py-1.5">
            {generated.map((l, i) => {
              const err = problems.find((p) => p.line === i + 1)
              return (
                <div key={i} className={cn('flex pr-3', l.ai && 'bg-ai/10 shadow-[inset_2px_0_0_var(--ai)]', err?.sev === 'error' && 'bg-destructive/10')}>
                  <span className="w-9 shrink-0 pr-2 text-right text-muted-foreground/50 select-none">{i + 1}</span>
                  <code className={cn('whitespace-pre', err?.sev === 'error' && 'underline decoration-destructive decoration-wavy underline-offset-2')}>
                    <Highlighted text={l.text || ' '} />
                  </code>
                </div>
              )
            })}
          </pre>
        )}
      </div>

      <footer className="shrink-0 border-t border-border bg-panel">
        <div className="flex h-6 items-center gap-3 px-2.5 text-[10px]">
          <span className={cn('flex items-center gap-1', errors ? 'text-destructive' : 'text-muted-foreground')}>
            <AlertCircle className="size-3" aria-hidden /> {errors} {errors === 1 ? 'erro' : 'erros'}
          </span>
          <span className={cn('flex items-center gap-1', warns ? 'text-warn' : 'text-muted-foreground')}>
            <AlertTriangle className="size-3" aria-hidden /> {warns} {warns === 1 ? 'aviso' : 'avisos'}
          </span>
          <span className="ml-auto text-muted-foreground">{editing ? 'Editando — somente leitura na composição' : 'Gerado a partir da timeline'}</span>
        </div>
        {problems.length > 0 && (
          <ul className="max-h-20 overflow-auto border-t border-border px-2.5 py-1 text-[11px]">
            {problems.map((p, i) => (
              <li key={i} className="flex items-start gap-1.5 py-0.5">
                {p.sev === 'error' ? <AlertCircle className="mt-0.5 size-3 shrink-0 text-destructive" aria-hidden /> : <AlertTriangle className="mt-0.5 size-3 shrink-0 text-warn" aria-hidden />}
                <span className="flex-1">{p.msg}</span>
                {p.line && <span className="font-mono text-muted-foreground">{file}:{p.line}</span>}
              </li>
            ))}
          </ul>
        )}
      </footer>
    </div>
  )
}
