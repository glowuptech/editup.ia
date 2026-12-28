'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as RPointerEvent } from 'react'
import {
  Blend,
  Copy,
  Eye,
  EyeOff,
  Flag,
  Headphones,
  Lock,
  LockOpen,
  Link2,
  Magnet,
  MousePointer2,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Code2,
  Diamond,
  Type,
  Shapes,
  Film,
  Music,
} from 'lucide-react'
import { useEditor, usePlayback, usePlaybackControls, resolveOverlap } from '@/lib/editup/store'
import { type Clip, type Track, type TrackKind, fmtTime } from '@/lib/editup/types'
import { cn } from '@/lib/utils'
import { ContextMenu, IconButton, MenuDropdown, type MenuItem } from './ui-kit'
import { Waveform } from './waveform'

const HEADER_W = 152
const RULER_H = 26
const TRACK_H: Record<TrackKind, number> = { video: 58, audio: 46, subtitle: 32, motion: 34, effect: 30 }
const KIND_COLOR: Record<TrackKind, string> = {
  video: 'var(--track-video)',
  audio: 'var(--track-audio)',
  subtitle: 'var(--track-subtitle)',
  motion: 'var(--track-motion)',
  effect: 'var(--track-effect)',
}
const DRAG_MIME = 'application/x-editup-items'

/* ---------------- Painel ---------------- */

export function TimelinePanel() {
  const ed = useEditor()
  const pc = usePlaybackControls()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [tool, setTool] = useState<'select' | 'razor'>('select')
  const [snapLine, setSnapLine] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<{ trackId: string; t: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)

  const trackMap = useMemo(() => new Map(ed.tracks.map((t) => [t.id, t])), [ed.tracks])
  const zoom = ed.zoom
  const width = ed.timelineLength * zoom
  const anySolo = ed.tracks.some((t) => t.solo)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || (e.target as HTMLElement).matches('input, textarea, select')) return
      if (e.key.toLowerCase() === 'v') setTool('select')
      else if (e.key.toLowerCase() === 'c') setTool('razor')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Ctrl + roda do mouse = zoom horizontal
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      ed.set({ zoom: Math.max(6, Math.min(120, ed.zoom * (e.deltaY < 0 ? 1.12 : 0.89))) })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [ed])

  const fit = () => {
    const el = scrollRef.current
    if (!el) return
    ed.set({ zoom: Math.max(6, Math.min(120, (el.clientWidth - HEADER_W - 40) / ed.duration)) })
  }

  /* --- arrastar / aparar clipes --- */
  const onClipDown = useCallback(
    (e: RPointerEvent, clip: Clip, mode: 'move' | 'trimL' | 'trimR') => {
      if (e.button !== 0) return
      e.stopPropagation()
      const track = trackMap.get(clip.trackId)

      if (tool === 'razor' && mode === 'move') {
        if (track?.locked) return
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
        const t = clip.start + (e.clientX - rect.left) / zoom
        ed.splitAt(t, [clip.id])
        return
      }

      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        ed.setSelection([clip.id], true)
        return
      }
      const linkedClips = clip.linkId ? ed.clips.filter((item) => item.linkId === clip.linkId) : [clip]
      if (track?.locked || linkedClips.some((item) => trackMap.get(item.trackId)?.locked)) return
      let sel = ed.selection
      if (!sel.includes(clip.id)) {
        sel = linkedClips.map((item) => item.id)
        ed.setSelection(sel)
      } else if (clip.linkId && mode === 'move') {
        sel = [...new Set([...sel, ...linkedClips.map((item) => item.id)])]
        ed.setSelection(sel)
      }

      const ids = mode === 'move' ? sel.filter((id) => !trackMap.get(ed.clips.find((c) => c.id === id)?.trackId ?? '')?.locked) : linkedClips.map((item) => item.id)
      const orig = new Map(ed.clips.filter((c) => ids.includes(c.id)).map((c) => [c.id, c]))
      const others = ed.clips.filter((c) => !ids.includes(c.id))
      const same = others.filter((c) => c.trackId === clip.trackId)
      const prevEnd = Math.max(0, ...same.filter((c) => c.start + c.duration <= clip.start + 0.001).map((c) => c.start + c.duration))
      const nextStart = Math.min(Infinity, ...same.filter((c) => c.start >= clip.start + clip.duration - 0.001).map((c) => c.start))
      const points = [0, pc.getT(), ...ed.markers.map((m) => m.t), ...others.flatMap((c) => [c.start, c.start + c.duration])]
      const x0 = e.clientX
      const y0 = e.clientY
      let started = false
      const MIN = 0.3

      const snap = (v: number) => {
        if (!ed.snapping) return null
        const thr = 8 / zoom
        let best: number | null = null
        for (const p of points) if (Math.abs(p - v) < thr && (best === null || Math.abs(p - v) < Math.abs(best - v))) best = p
        return best
      }

      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - x0
        if (!started) {
          if (Math.abs(dx) < 3 && Math.abs(ev.clientY - y0) < 3) return
          started = true
          ed.snapshot()
        }
        let dt = dx / zoom
        const o = orig.get(clip.id)!

        if (mode === 'move') {
          const minStart = Math.min(...[...orig.values()].map((c) => c.start))
          dt = Math.max(dt, -minStart)
          const s1 = snap(o.start + dt)
          const s2 = snap(o.start + o.duration + dt)
          let snapped: number | null = null
          if (s1 !== null) {
            dt = s1 - o.start
            snapped = s1
          } else if (s2 !== null) {
            dt = s2 - (o.start + o.duration)
            snapped = s2
          }
          setSnapLine(snapped)
          let laneId = clip.trackId
          if (orig.size === 1) {
            document.querySelectorAll<HTMLElement>('[data-lane-id]').forEach((lane) => {
              const r = lane.getBoundingClientRect()
              if (ev.clientY >= r.top && ev.clientY <= r.bottom) {
                const tr = trackMap.get(lane.dataset.laneId ?? '')
                if (tr && tr.kind === clip.kind && !tr.locked) laneId = tr.id
              }
            })
          }
          ed.live((cs) =>
            cs.map((c) => {
              const oc = orig.get(c.id)
              if (!oc) return c
              return { ...c, start: Math.max(0, oc.start + dt), trackId: c.id === clip.id ? laneId : c.trackId }
            }),
          )
        } else if (mode === 'trimL') {
          let ns = o.start + dt
          const sn = snap(ns)
          if (sn !== null) {
            ns = sn
            setSnapLine(sn)
          } else setSnapLine(null)
          ns = Math.max(prevEnd, Math.min(ns, o.start + o.duration - MIN))
          if (o.kind === 'video' || o.kind === 'audio') ns = Math.max(ns, o.start - o.offset / o.props.speed)
          const d = ns - o.start
          ed.live((cs) => cs.map((c) => {
            const original = orig.get(c.id)
            return original ? { ...c, start: ns, duration: original.duration - d, offset: original.offset + d * original.props.speed } : c
          }))
        } else {
          let ne = o.start + o.duration + dt
          const sn = snap(ne)
          if (sn !== null) {
            ne = sn
            setSnapLine(sn)
          } else setSnapLine(null)
          ne = Math.max(o.start + MIN, Math.min(ne, nextStart))
          ed.live((cs) => cs.map((c) => {
            const original = orig.get(c.id)
            return original ? { ...c, duration: ne - original.start } : c
          }))
        }
      }

      const up = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        setSnapLine(null)
        if (!started || mode !== 'move') return
        ed.live((cs) => {
          if (orig.size === 1) {
            const m = cs.find((c) => c.id === clip.id)
            if (!m) return cs
            const r = resolveOverlap(cs, m, orig.get(clip.id))
            return cs.map((c) => (c.id === r.id ? r : c))
          }
          const moved = cs.filter((c) => orig.has(c.id))
          const clash = moved.some((m) => cs.some((o) => !orig.has(o.id) && o.trackId === m.trackId && m.start < o.start + o.duration - 0.001 && m.start + m.duration > o.start + 0.001))
          return clash ? cs.map((c) => orig.get(c.id) ?? c) : cs
        })
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
    },
    [ed, pc, trackMap, tool, zoom],
  )

  const onClipContext = useCallback(
    (e: React.MouseEvent, clip: Clip) => {
      e.preventDefault()
      e.stopPropagation()
      if (!ed.selection.includes(clip.id)) ed.setSelection([clip.id])
      const t = pc.getT()
      setMenu({
        x: e.clientX,
        y: e.clientY,
        items: [
          { label: 'Dividir na posição do cursor', icon: Scissors, shortcut: 'S', onSelect: () => ed.splitAt(t, [clip.id]), disabled: !(t > clip.start && t < clip.start + clip.duration) },
          { label: 'Duplicar', icon: Copy, shortcut: 'Ctrl+D', onSelect: ed.duplicateSelected },
          ...(clip.linkId ? [{ label: 'Desvincular áudio e vídeo', icon: Link2, onSelect: () => ed.unlinkClips([clip.id]) }] : []),
          ...(clip.transitionIn ? [{ label: `Remover transição (${clip.transitionIn})`, icon: Blend, onSelect: () => ed.updateClips([clip.id], { transitionIn: undefined }) }] : []),
          { label: 'Ver no código', icon: Code2, onSelect: () => ed.set({ inspOpen: true, inspTab: 'code' }) },
          { separator: true },
          { label: 'Excluir', icon: Trash2, shortcut: 'Del', danger: true, onSelect: ed.deleteSelected },
        ],
      })
    },
    [ed, pc],
  )

  /* --- soltar da biblioteca / arquivos do sistema --- */
  const onLaneDragOver = (e: DragEvent, track: Track) => {
    if (!e.dataTransfer.types.includes(DRAG_MIME) && !e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    const rect = e.currentTarget.getBoundingClientRect()
    setDropAt({ trackId: track.id, t: Math.max(0, (e.clientX - rect.left) / zoom) })
  }
  const onLaneDrop = async (e: DragEvent, track: Track) => {
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    const t = Math.max(0, (e.clientX - rect.left) / zoom)
    setDropAt(null)
    const raw = e.dataTransfer.getData(DRAG_MIME)
    if (raw) {
      try {
        ed.addFromLibrary(JSON.parse(raw), t, track.id)
      } catch {
        /* ignorado */
      }
    } else if (e.dataTransfer.files.length) {
      try {
        const imported = await ed.importFiles(Array.from(e.dataTransfer.files))
        ed.addFromLibrary(imported.map(a => ({id:a.id,name:a.name,kind:a.kind,duration:a.duration})), t, track.id)
      } catch (error) { window.alert(error instanceof Error ? error.message : 'Falha ao importar arquivos.') }
    }
  }

  const rulerDown = (e: RPointerEvent) => {
    if (e.button !== 0) return
    const lane = e.currentTarget as HTMLElement
    const set = (cx: number) => pc.setT(Math.max(0, (cx - lane.getBoundingClientRect().left) / zoom))
    set(e.clientX)
    const move = (ev: PointerEvent) => set(ev.clientX)
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const kindLabels: Record<TrackKind, string> = { video: 'Faixa de vídeo', audio: 'Faixa de áudio', subtitle: 'Faixa de legendas', motion: 'Faixa de motion', effect: 'Faixa de efeitos' }

  return (
    <section aria-label="Timeline" className="flex h-full min-w-0 flex-col bg-panel">
      <header className="flex h-9 shrink-0 items-center gap-0.5 border-b border-border px-2">
        <IconButton icon={MousePointer2} label="Seleção" shortcut="V" active={tool === 'select'} onClick={() => setTool('select')} />
        <IconButton icon={Scissors} label="Lâmina (clique no clipe)" shortcut="C" active={tool === 'razor'} onClick={() => setTool((t) => (t === 'razor' ? 'select' : 'razor'))} />
        <div className="mx-1 h-4 w-px bg-border" />
        <IconButton icon={Scissors} label="Dividir no cursor" shortcut="S" iconClassName="rotate-90" onClick={() => ed.splitAt(pc.getT())} />
        <IconButton icon={Copy} label="Duplicar" shortcut="Ctrl+D" disabled={!ed.selection.length} onClick={ed.duplicateSelected} />
        <IconButton icon={Trash2} label="Excluir" shortcut="Del" disabled={!ed.selection.length} onClick={ed.deleteSelected} />
        <div className="mx-1 h-4 w-px bg-border" />
        <IconButton icon={Magnet} label="Ímã (snapping)" shortcut="N" active={ed.snapping} onClick={() => ed.set({ snapping: !ed.snapping })} />
        <IconButton icon={Flag} label="Adicionar marcador" shortcut="M" onClick={() => ed.addMarker(pc.getT(), `Marcador ${ed.markers.length + 1}`)} />
        <MenuDropdown
          label="Adicionar faixa"
          triggerClassName="flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
          trigger={() => (
            <>
              <Plus className="size-3.5" aria-hidden /> Faixa
            </>
          )}
          items={[
            { heading: 'Nova faixa' },
            { label: 'Vídeo', icon: Film, onSelect: () => ed.addTrack('video') },
            { label: 'Áudio', icon: Music, onSelect: () => ed.addTrack('audio') },
            { label: 'Legendas', icon: Type, onSelect: () => ed.addTrack('subtitle') },
            { label: 'Motion', icon: Shapes, onSelect: () => ed.addTrack('motion') },
            { label: 'Efeitos', icon: Wand2, onSelect: () => ed.addTrack('effect') },
          ]}
        />
        <div className="flex-1" />
        <div className="hidden items-center gap-2 pr-2 text-[11px] text-muted-foreground md:flex">
          {ed.selection.length > 0 ? `${ed.selection.length} selecionado${ed.selection.length > 1 ? 's' : ''}` : `${ed.clips.length} clipes`}
          <span className="font-mono">· {fmtTime(ed.duration, ed.fps)}</span>
        </div>
        <IconButton icon={ZoomOut} label="Reduzir zoom" onClick={() => ed.set({ zoom: Math.max(6, ed.zoom / 1.3) })} />
        <input
          aria-label="Zoom da timeline"
          type="range"
          min={6}
          max={120}
          value={ed.zoom}
          onChange={(e) => ed.set({ zoom: +e.target.value })}
          className="eu-range !w-24"
          style={{ ['--fill' as string]: `${((ed.zoom - 6) / 114) * 100}%` }}
        />
        <IconButton icon={ZoomIn} label="Aumentar zoom" onClick={() => ed.set({ zoom: Math.min(120, ed.zoom * 1.3) })} />
        <IconButton icon={Maximize2} label="Ajustar à janela" onClick={fit} />
      </header>

      <div
        ref={scrollRef}
        className={cn('relative min-h-0 flex-1 overflow-auto', tool === 'razor' && 'cursor-crosshair')}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) ed.setSelection([])
        }}
      >
        <div className="relative min-h-full" style={{ width: HEADER_W + width }}>
          {/* Régua */}
          <div className="sticky top-0 z-30 flex border-b border-border bg-panel" style={{ height: RULER_H, width: HEADER_W + width }}>
            <div className="sticky left-0 z-40 flex shrink-0 items-center gap-1.5 border-r border-border bg-panel px-2.5 text-[10px] text-muted-foreground" style={{ width: HEADER_W }}>
              <span className="font-mono">{ed.fps} fps</span>
              <span>·</span>
              <span>{ed.tracks.length} faixas</span>
            </div>
            <div className="relative cursor-pointer" style={{ width }} onPointerDown={rulerDown}>
              <RulerTicks zoom={zoom} length={ed.timelineLength} />
              {ed.markers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  title={`${m.label} — ${fmtTime(m.t, ed.fps)}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => pc.setT(m.t)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenu({ x: e.clientX, y: e.clientY, items: [{ label: `Ir para “${m.label}”`, icon: Flag, onSelect: () => pc.setT(m.t) }, { separator: true }, { label: 'Remover marcador', icon: Trash2, danger: true, onSelect: () => ed.removeMarker(m.id) }] })
                  }}
                  className="group absolute top-0 z-10 -translate-x-1/2 outline-none"
                  style={{ left: m.t * zoom }}
                >
                  <Flag className={cn('size-3.5 drop-shadow', m.ai ? 'fill-ai text-ai' : m.kind === 'cut' ? 'fill-destructive text-destructive' : 'fill-warn text-warn')} aria-label={m.label} />
                  <span className="pointer-events-none absolute top-0 left-4 hidden max-w-32 truncate rounded bg-popover px-1 text-[10px] whitespace-nowrap group-hover:block group-focus-visible:block">{m.label}</span>
                </button>
              ))}
              <PlayheadHead zoom={zoom} />
            </div>
          </div>

          {/* Faixas */}
          {ed.tracks.map((track) => {
            const h = TRACK_H[track.kind]
            const clips = ed.clips.filter((c) => c.trackId === track.id)
            const effectiveMuted = track.muted || (anySolo && !track.solo && track.kind === 'audio')
            return (
              <div key={track.id} className="flex border-b border-border/70" style={{ height: h, width: HEADER_W + width }}>
                <TrackHeader track={track} height={h} />
                <div
                  data-lane-id={track.id}
                  role="group"
                  aria-label={`${kindLabels[track.kind]} ${track.name}`}
                  className={cn('relative shrink-0', track.hidden && 'opacity-40', effectiveMuted && 'opacity-60')}
                  style={{
                    width,
                    backgroundImage: track.locked ? 'repeating-linear-gradient(135deg, transparent 0 6px, rgba(255,255,255,.035) 6px 12px)' : undefined,
                  }}
                  onPointerDown={(e) => e.target === e.currentTarget && ed.setSelection([])}
                  onDragOver={(e) => onLaneDragOver(e, track)}
                  onDragLeave={() => setDropAt(null)}
                  onDrop={(e) => onLaneDrop(e, track)}
                >
                  {clips.map((c) => (
                    <ClipView
                      key={c.id}
                      clip={c}
                      zoom={zoom}
                      height={h}
                      selected={ed.selection.includes(c.id)}
                      locked={track.locked}
                      razor={tool === 'razor'}
                      onDown={onClipDown}
                      onContext={onClipContext}
                    />
                  ))}
                  {dropAt?.trackId === track.id && <div className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-primary" style={{ left: dropAt.t * zoom }} />}
                </div>
              </div>
            )
          })}

          {snapLine !== null && <div className="pointer-events-none absolute top-0 bottom-0 z-[18] w-px bg-warn" style={{ left: HEADER_W + snapLine * zoom }} />}
          <PlayheadLine zoom={zoom} />
        </div>
      </div>
      <AutoFollow scrollRef={scrollRef} zoom={zoom} />
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </section>
  )
}

/* ---------------- Playhead ---------------- */

function PlayheadLine({ zoom }: { zoom: number }) {
  const { t } = usePlayback()
  return <div className="pointer-events-none absolute top-0 bottom-0 z-[15] w-px bg-primary" style={{ left: HEADER_W + t * zoom }} />
}

function PlayheadHead({ zoom }: { zoom: number }) {
  const { t } = usePlayback()
  return (
    <div className="pointer-events-none absolute top-0 z-20" style={{ left: t * zoom }}>
      <div className="-ml-[7px] flex h-[18px] w-3.5 items-start justify-center">
        <svg viewBox="0 0 14 18" className="size-full fill-primary" aria-hidden>
          <path d="M1 1h12v9l-6 7-6-7z" />
        </svg>
      </div>
    </div>
  )
}

function AutoFollow({ scrollRef, zoom }: { scrollRef: React.RefObject<HTMLDivElement | null>; zoom: number }) {
  const { t, playing } = usePlayback()
  useEffect(() => {
    const el = scrollRef.current
    if (!playing || !el) return
    const x = t * zoom
    if (x > el.scrollLeft + el.clientWidth - HEADER_W - 40 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 60)
  }, [t, playing, zoom, scrollRef])
  return null
}

/* ---------------- Régua ---------------- */

const RulerTicks = memo(function RulerTicks({ zoom, length }: { zoom: number; length: number }) {
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60]
  const major = steps.find((s) => s * zoom >= 76) ?? 60
  const minor = major / (major <= 1 ? 5 : major === 2 ? 4 : 5)
  const labels: number[] = []
  let path = ''
  for (let t = 0; t <= length + 0.001; t += minor) {
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 0.001
    const x = (t * zoom).toFixed(1)
    path += `M${x} ${isMajor ? 12 : 19}V26`
    if (isMajor) labels.push(t)
  }
  return (
    <>
      <svg className="absolute inset-0 text-border-strong" width={length * zoom} height={RULER_H} aria-hidden>
        <path d={path} stroke="currentColor" strokeWidth="1" fill="none" />
      </svg>
      {labels.map((t) => (
        <span key={t} className="pointer-events-none absolute top-0.5 pl-1 font-mono text-[10px] text-muted-foreground select-none" style={{ left: t * zoom }}>
          {Math.floor(t / 60)}:{String(Math.floor(t % 60)).padStart(2, '0')}
          {t % 1 ? '.5' : ''}
        </span>
      ))}
    </>
  )
})

/* ---------------- Cabeçalho da faixa ---------------- */

function TrackHeader({ track, height }: { track: Track; height: number }) {
  const ed = useEditor()
  const compact = height < 40
  const color = KIND_COLOR[track.kind]
  const isAudio = track.kind === 'audio'
  return (
    <div className="sticky left-0 z-20 flex shrink-0 flex-col justify-center gap-0.5 border-r border-border bg-panel px-2" style={{ width: HEADER_W }}>
      <div className="flex items-center gap-1.5">
        <span className="flex h-4 min-w-6 items-center justify-center rounded-[4px] px-1 font-mono text-[10px] font-semibold text-black/80" style={{ background: color }}>
          {track.short}
        </span>
        {!compact && <span className="min-w-0 flex-1 truncate text-[11px] font-medium">{track.name}</span>}
        {compact && (
          <div className="ml-auto flex items-center gap-0.5">
            <IconButton size="xs" icon={track.locked ? Lock : LockOpen} label={track.locked ? 'Destravar faixa' : 'Travar faixa'} active={track.locked} onClick={() => ed.updateTrack(track.id, { locked: !track.locked })} />
            <IconButton size="xs" icon={track.hidden ? EyeOff : Eye} label={track.hidden ? 'Mostrar faixa' : 'Ocultar faixa'} active={track.hidden} onClick={() => ed.updateTrack(track.id, { hidden: !track.hidden })} />
          </div>
        )}
      </div>
      {!compact && (
        <div className="flex items-center gap-0.5">
          <IconButton size="xs" icon={track.locked ? Lock : LockOpen} label={track.locked ? 'Destravar faixa' : 'Travar faixa'} active={track.locked} onClick={() => ed.updateTrack(track.id, { locked: !track.locked })} />
          <IconButton size="xs" icon={track.hidden ? EyeOff : Eye} label={track.hidden ? 'Mostrar faixa' : 'Ocultar faixa'} active={track.hidden} onClick={() => ed.updateTrack(track.id, { hidden: !track.hidden })} />
          {isAudio && (
            <>
              <IconButton size="xs" icon={track.muted ? VolumeX : Volume2} label={track.muted ? 'Ativar áudio' : 'Silenciar faixa'} active={track.muted} onClick={() => ed.updateTrack(track.id, { muted: !track.muted })} />
              <IconButton size="xs" icon={Headphones} label="Solo" active={track.solo} onClick={() => ed.updateTrack(track.id, { solo: !track.solo })} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

/* ---------------- Clipe ---------------- */

interface ClipViewProps {
  clip: Clip
  zoom: number
  height: number
  selected: boolean
  locked: boolean
  razor: boolean
  onDown: (e: RPointerEvent, clip: Clip, mode: 'move' | 'trimL' | 'trimR') => void
  onContext: (e: React.MouseEvent, clip: Clip) => void
}

const ClipView = memo(function ClipView({ clip, zoom, height, selected, locked, razor, onDown, onContext }: ClipViewProps) {
  const color = KIND_COLOR[clip.kind]
  const w = Math.max(4, clip.duration * zoom - 1)
  const KindIcon = clip.kind === 'effect' ? Wand2 : clip.kind === 'motion' ? Shapes : clip.kind === 'subtitle' ? Type : clip.kind === 'audio' ? Music : Film
  const pending = clip.ai === 'pending'

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${clip.name}, ${clip.duration.toFixed(1)} segundos${clip.linkId ? ', áudio e vídeo vinculados' : ''}`}
      aria-pressed={selected}
      data-clip-id={clip.id}
      onPointerDown={(e) => onDown(e, clip, 'move')}
      onContextMenu={(e) => onContext(e, clip)}
      className={cn(
        'group absolute top-[3px] overflow-hidden rounded-[5px] border outline-none',
        razor ? 'cursor-crosshair' : locked ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing',
        selected ? 'z-10 border-primary ring-2 ring-primary' : pending ? 'border-dashed border-ai ring-1 ring-ai/70' : 'border-black/40 hover:border-white/30',
      )}
      style={{
        left: clip.start * zoom,
        width: w,
        height: height - 7,
        background: `color-mix(in oklab, ${color} ${clip.kind === 'video' ? 22 : 30}%, #16161a)`,
      }}
    >
      {clip.kind === 'video' && clip.thumb && (
        <div className="absolute inset-0 opacity-90" style={{ backgroundImage: `url(${clip.thumb})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }} />
      )}
      {clip.kind === 'audio' && (
        <Waveform seed={clip.name + clip.offset} width={w} barWidth={2} gap={1} className="absolute inset-x-0 top-3 bottom-0.5 h-[calc(100%-14px)] w-full" />
      )}
      {clip.kind === 'audio' && <style>{`[data-clip-id="${clip.id}"] svg{color:${color};opacity:.85}`}</style>}

      <div className={cn('relative flex h-4 items-center gap-1 px-1.5 text-[10px] leading-none font-medium', clip.kind === 'video' ? 'bg-black/55 text-white' : 'text-white/90')} style={clip.kind === 'video' || clip.kind === 'audio' ? undefined : { height: '100%' }}>
        {clip.kind !== 'video' && clip.kind !== 'audio' && <KindIcon className="size-3 shrink-0 opacity-80" style={{ color }} aria-hidden />}
        <span className="truncate">{clip.kind === 'subtitle' ? (clip.text ?? clip.name) : clip.name}</span>
        {clip.linkId && <Link2 className="size-3 shrink-0 opacity-80" aria-hidden />}
        {(pending || clip.ai === 'accepted') && <Sparkles className={cn('ml-auto size-3 shrink-0', pending ? 'text-ai' : 'text-ai/70')} aria-label="Criado pela IA" />}
        {clip.props.speed !== 1 && <span className="ml-auto shrink-0 rounded bg-black/50 px-1 font-mono">{clip.props.speed}x</span>}
      </div>

      {clip.transitionIn && (
        <span title={`Transição: ${clip.transitionIn}`} className="absolute top-1/2 left-0 z-10 flex size-4 -translate-y-1/2 items-center justify-center rounded-r bg-black/75 text-primary">
          <Blend className="size-3" aria-hidden />
        </span>
      )}

      {(selected || clip.keyframes.length > 0) &&
        clip.keyframes.map((k) => (
          <Diamond key={k.id} className="absolute bottom-0.5 size-2 -translate-x-1/2 fill-warn text-warn" style={{ left: k.t * zoom }} aria-label={`Keyframe de ${k.prop}`} />
        ))}

      {!locked && !razor && (
        <>
          <div onPointerDown={(e) => onDown(e, clip, 'trimL')} className="absolute inset-y-0 left-0 z-20 w-1.5 cursor-ew-resize bg-white/0 hover:bg-white/45" />
          <div onPointerDown={(e) => onDown(e, clip, 'trimR')} className="absolute inset-y-0 right-0 z-20 w-1.5 cursor-ew-resize bg-white/0 hover:bg-white/45" />
        </>
      )}
    </div>
  )
})
