'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Player, type PlayerRef } from '@remotion/player'
import { EditUpComposition } from './remotion-composition'
import {
  ChevronLeft,
  ChevronRight,
  Frame,
  Gauge,
  Maximize,
  Monitor,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  ZoomIn,
  Grid3x3,
} from 'lucide-react'
import { useEditor, usePlayback, type PreviewQuality } from '@/lib/editup/store'
import { ASPECTS, type Clip, type Keyframe, fmtTime } from '@/lib/editup/types'
import { linearVolume, videoOutputMuted } from '@/lib/editup/media-audio.mjs'
import { drawComposition } from '@/lib/composition/browser.mjs'
import { cn } from '@/lib/utils'
import { Dropdown, IconButton, MenuList, useElementSize, inputClass } from './ui-kit'

function SyncedMedia({ clip, t, playing, muted = false }: { clip: Clip; t: number; playing: boolean; muted?: boolean }) {
  const ed = useEditor()
  const ref = useRef<HTMLMediaElement>(null)
  const asset = ed.media.find(a => a.id === clip.mediaId)
  useEffect(() => {
    const el = ref.current
    if (!el || !asset) return
    const wanted = clip.offset + t - clip.start
    if (Math.abs(el.currentTime - wanted) > (playing ? 0.18 : 0.02)) {
      try { el.currentTime = Math.max(0, wanted) } catch { /* metadata pending */ }
    }
    if (clip.kind === 'audio' || clip.kind === 'video') el.volume = linearVolume(clip.props.volume)
    if (playing) el.play().catch(() => {})
    else el.pause()
  }, [asset, clip.offset, clip.start, t, playing, clip.kind, clip.props.volume])
  if (!asset) return null
  if (asset.kind === 'image') return <img src={asset.url} alt="" className="size-full object-cover" />
  if (clip.kind === 'audio') return <audio ref={ref as React.RefObject<HTMLAudioElement>} src={asset.url} muted={muted} preload="auto" />
  return <video ref={ref as React.RefObject<HTMLVideoElement>} src={asset.url} muted={muted} playsInline preload="auto" className="size-full object-cover" />
}

/* ---------------- Cálculo do quadro ---------------- */

function valueAt(clip: Clip, prop: string, base: number, t: number): number {
  const kfs = clip.keyframes.filter((k: Keyframe) => k.prop === prop).sort((a, b) => a.t - b.t)
  if (!kfs.length) return base
  const rel = t - clip.start
  if (rel <= kfs[0].t) return kfs[0].value
  if (rel >= kfs[kfs.length - 1].t) return kfs[kfs.length - 1].value
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i]
    const b = kfs[i + 1]
    if (rel >= a.t && rel <= b.t) return a.value + ((b.value - a.value) * (rel - a.t)) / (b.t - a.t || 1)
  }
  return base
}

function ease(name: string, p: number) {
  const x = Math.max(0, Math.min(1, p))
  switch (name) {
    case 'linear':
      return x
    case 'ease-in':
      return x * x
    case 'ease-in-out':
      return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2
    case 'spring':
      return 1 - Math.cos(x * Math.PI * 4.5) * Math.exp(-x * 5) * (1 - x)
    default:
      return 1 - (1 - x) * (1 - x)
  }
}

function animState(c: Clip, t: number) {
  const rel = t - c.start
  const d = Math.max(0.05, c.props.animDuration)
  let op = 1
  let sc = 1
  let dx = 0
  let dy = 0
  const apply = (kind: string, p: number, dir: 1 | -1) => {
    const e = ease(c.props.easing, p)
    if (kind === 'Fade') op *= e
    if (kind === 'Zoom') {
      sc *= 0.6 + 0.4 * e
      op *= e
    }
    if (kind === 'Subir') {
      dy += dir * (1 - e) * 8
      op *= e
    }
    if (kind === 'Deslizar da esquerda') {
      dx -= (1 - e) * 20 * dir
      op *= e
    }
    if (kind === 'Digitar') op *= e
  }
  if (rel < d) apply(c.props.animIn, rel / d, 1)
  const remain = c.duration - rel
  if (remain < d) apply(c.props.animOut === 'Nenhuma' ? 'Nenhuma' : c.props.animOut, remain / d, -1)
  return { op, sc, dx, dy }
}

function useFrame(t: number) {
  const { clips, tracks } = useEditor()
  return useMemo(() => {
    const visible = (c: Clip) => !tracks.find((tr) => tr.id === c.trackId)?.hidden && t >= c.start && t < c.start + c.duration
    const order = tracks.map((tr) => tr.id)
    const sorted = (kind: Clip['kind']) => clips.filter((c) => c.kind === kind && visible(c)).sort((a, b) => order.indexOf(b.trackId) - order.indexOf(a.trackId))
    return {
      videos: sorted('video'),
      subtitles: sorted('subtitle'),
      motions: sorted('motion'),
      effects: sorted('effect'),
    }
  }, [clips, tracks, t])
}

/* ---------------- Painel ---------------- */

const ZOOMS = [0.5, 0.75, 1, 1.5, 2]
const QUALITIES: PreviewQuality[] = ['Completa', '1/2', '1/4', 'Rascunho']

export function MonitorPanel() {
  const ed = useEditor()
  const pb = usePlayback()
  const [vpRef, size] = useElementSize<HTMLDivElement>()
  const rootRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<PlayerRef>(null)
  const [muted, setMuted] = useState(false)
  const [loop, setLoop] = useState(false)
  const frame = useFrame(pb.t)
  const playerMedia = useMemo(() => ed.media.map(asset => ({id: asset.id, kind: asset.kind, src: asset.url, hasAudio: asset.hasAudio})), [ed.media])
  const playerInputProps = useMemo(() => ({clips: ed.clips, tracks: ed.tracks, media: playerMedia, width: ed.dims.w, height: ed.dims.h}), [ed.clips, ed.tracks, playerMedia, ed.dims.w, ed.dims.h])

  useEffect(() => {
    const player = playerRef.current
    if (!player) return
    if (pb.playing && !player.isPlaying()) player.play()
    if (!pb.playing && player.isPlaying()) player.pause()
  }, [pb.playing])

  useEffect(() => {
    const player = playerRef.current
    if (!player || pb.playing) return
    const target = Math.max(0, Math.min(Math.round(pb.t * ed.fps), Math.ceil(ed.duration * ed.fps) - 1))
    if (player.getCurrentFrame() !== target) player.seekTo(target)
  }, [pb.playing, pb.t, ed.duration, ed.fps])

  useEffect(() => {
    const player = playerRef.current
    if (!player) return
    if (muted) player.mute()
    else player.unmute()
  }, [muted])

  useEffect(() => {
    const player = playerRef.current
    if (!player) return
    const uiFrameStep = Math.max(1, Math.round(ed.fps / 12))
    const lastFrame = Math.ceil(ed.duration * ed.fps) - 1
    const onFrame = ({detail}: {detail: {frame: number}}) => {
      if (detail.frame % uiFrameStep === 0 || detail.frame >= lastFrame) pb.setT(detail.frame / ed.fps)
    }
    const onEnded = () => {
      if (loop) { pb.setT(0); pb.setPlaying(true); playerRef.current?.play() }
      else { pb.setT(player.getCurrentFrame() / ed.fps); pb.setPlaying(false) }
    }
    player.addEventListener('frameupdate', onFrame)
    player.addEventListener('ended', onEnded)
    return () => {
      player.removeEventListener('frameupdate', onFrame)
      player.removeEventListener('ended', onEnded)
    }
  }, [ed.duration, ed.fps, loop, pb.setT, pb.setPlaying])

  const pad = 20
  const aw = Math.max(0, size.w - pad * 2)
  const ah = Math.max(0, size.h - pad * 2)
  const fit = Math.min(aw / ed.dims.w, ah / ed.dims.h)
  const k = fit * ed.previewZoom
  const fw = ed.dims.w * k
  const fh = ed.dims.h * k

  const fx = frame.effects.reduce(
    (acc, e) => {
      const inten = e.props.intensity / 100
      if (e.name.toLowerCase().includes('lut')) acc.filter += ` saturate(${1 + 0.18 * inten}) hue-rotate(${-10 * inten}deg) contrast(${1 + 0.06 * inten})`
      if (e.name.toLowerCase().includes('zoom')) acc.zoom *= 1 + 0.12 * inten * ((pb.t - e.start) / e.duration)
      if (e.name.toLowerCase().includes('vinheta')) acc.vignette = inten
      return acc
    },
    { filter: '', zoom: 1, vignette: 0 },
  )

  const step = (frames: number) => pb.setT(pb.t + frames / ed.fps)

  const togglePlay = () => {
    if (loop && !pb.playing && pb.t >= ed.duration - 0.05) pb.setT(0)
    pb.toggle()
  }

  const goFullscreen = () => {
    const el = vpRef.current
    if (!document.fullscreenElement) el?.requestFullscreen?.().catch(() => {})
    else document.exitFullscreen?.()
  }

  const aspectLabel = ed.aspect === 'custom' ? `${ed.custom.w}×${ed.custom.h}` : ed.aspect

  return (
    <section ref={rootRef} aria-label="Monitor de programa" className="@container flex h-full min-w-0 flex-col bg-panel">
      <header className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
        <Monitor className="size-3.5 text-muted-foreground" aria-hidden />
        <h2 className="mr-1 hidden text-[11px] font-semibold tracking-wide uppercase @sm:block">Programa</h2>

        <Dropdown
          label="Proporção"
          triggerClassName="flex h-6 items-center gap-1.5 rounded-md border border-border bg-background/60 px-2 text-[11px] font-medium hover:border-border-strong"
          trigger={() => (
            <>
              <Frame className="size-3 text-primary" aria-hidden />
              {aspectLabel}
            </>
          )}
          className="w-60"
        >
          {(close) => (
            <div className="text-[12px]">
              <div className="px-2 pt-1.5 pb-1 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">Proporção da composição</div>
              {ASPECTS.filter((a) => a.id !== 'custom').map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    ed.setAspect(a.id)
                    close()
                  }}
                  className={cn('flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-accent', ed.aspect === a.id && 'bg-primary/10 text-primary')}
                >
                  <span className="flex size-6 items-center justify-center">
                    <span className="block rounded-[2px] border-[1.5px] border-current" style={{ width: a.w >= a.h ? 20 : (20 * a.w) / a.h, height: a.w >= a.h ? (20 * a.h) / a.w : 20 }} />
                  </span>
                  <span className="flex-1">
                    <span className="block font-medium">{a.label}</span>
                    <span className="block text-[10px] text-muted-foreground">
                      {a.w}×{a.h} · {a.hint}
                    </span>
                  </span>
                </button>
              ))}
              <div className="mt-1 border-t border-border p-2">
                <div className="mb-1.5 text-[11px] font-medium">Resolução personalizada</div>
                <div className="flex items-center gap-1.5">
                  <input aria-label="Largura" type="number" min={64} max={8192} value={ed.custom.w} onChange={(e) => ed.set({ custom: { ...ed.custom, w: Math.max(64, +e.target.value || 64) }, aspect: 'custom' })} className={cn(inputClass, 'font-mono')} />
                  <span className="text-muted-foreground">×</span>
                  <input aria-label="Altura" type="number" min={64} max={8192} value={ed.custom.h} onChange={(e) => ed.set({ custom: { ...ed.custom, h: Math.max(64, +e.target.value || 64) }, aspect: 'custom' })} className={cn(inputClass, 'font-mono')} />
                </div>
              </div>
            </div>
          )}
        </Dropdown>

        <span className="hidden font-mono text-[10px] text-muted-foreground @md:inline">
          {ed.dims.w}×{ed.dims.h} · {ed.fps} fps
        </span>

        <div className="flex-1" />

        <Dropdown
          label="Zoom do monitor"
          triggerClassName="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
          trigger={() => (
            <>
              <ZoomIn className="size-3" aria-hidden />
              {Math.round(ed.previewZoom * 100)}%
            </>
          )}
          alignRight
        >
          {(close) => (
            <MenuList
              onClose={close}
              items={[
                { heading: 'Zoom' },
                { label: 'Ajustar', checked: ed.previewZoom === 1, onSelect: () => ed.set({ previewZoom: 1 }) },
                ...ZOOMS.filter((z) => z !== 1).map((z) => ({ label: `${z * 100}%`, checked: ed.previewZoom === z, onSelect: () => ed.set({ previewZoom: z }) })),
              ]}
            />
          )}
        </Dropdown>
        <Dropdown
          label="Qualidade do preview"
          triggerClassName="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
          trigger={() => (
            <>
              <Gauge className="size-3" aria-hidden />
              <span className="hidden @sm:inline">{ed.previewQuality}</span>
            </>
          )}
          alignRight
        >
          {(close) => <MenuList onClose={close} items={[{ heading: 'Qualidade do preview' }, ...QUALITIES.map((q) => ({ label: q, checked: ed.previewQuality === q, onSelect: () => ed.set({ previewQuality: q }) }))]} />}
        </Dropdown>
        <IconButton icon={Grid3x3} label="Guias de segurança" active={ed.safeGuides} onClick={() => ed.set({ safeGuides: !ed.safeGuides })} />
        <IconButton icon={Maximize} label="Tela cheia" onClick={goFullscreen} />
      </header>

      <div ref={vpRef} className="eu-checker relative min-h-0 flex-1 overflow-hidden bg-background">
        <div className="absolute inset-0 flex items-center justify-center">
          {size.w > 0 && (
            <div
              role="img"
              aria-label={`Quadro do vídeo no tempo ${fmtTime(pb.t, ed.fps)}`}
              className="relative shrink-0 overflow-hidden bg-black shadow-2xl shadow-black/70 ring-1 ring-white/10 transition-[width,height] duration-300"
              style={{ width: fw, height: fh, filter: ed.previewQuality === 'Rascunho' ? 'blur(0.4px)' : undefined }}
            >
              <Player
                ref={playerRef}
                component={EditUpComposition}
                inputProps={playerInputProps}
                durationInFrames={Math.max(1, Math.ceil(ed.duration * ed.fps))}
                compositionWidth={ed.dims.w}
                compositionHeight={ed.dims.h}
                fps={ed.fps}
                initialFrame={Math.max(0, Math.min(Math.round(pb.t * ed.fps), Math.ceil(ed.duration * ed.fps) - 1))}
                controls={false}
                loop={false}
                initiallyMuted={muted}
                style={{width: '100%', height: '100%'}}
              />
              {ed.safeGuides && (
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute inset-[5%] border border-dashed border-warn/70" />
                  <div className="absolute inset-[10%] border border-dashed border-primary/80" />
                  <div className="absolute top-1/2 left-0 h-px w-full bg-white/20" />
                  <div className="absolute top-0 left-1/2 h-full w-px bg-white/20" />
                  <span className="absolute top-[5%] left-[5%] bg-black/60 px-1 font-mono text-[9px] text-warn">ação 95%</span>
                  <span className="absolute top-[10%] left-[10%] bg-black/60 px-1 font-mono text-[9px] text-primary">título 90%</span>
                </div>
              )}
              {!frame.videos.length && (
                <div className="absolute inset-0 flex items-center justify-center text-[11px] text-white/40">Sem vídeo neste ponto</div>
              )}
            </div>
          )}
        </div>
        <div className="pointer-events-none absolute bottom-2 left-2.5 flex items-center gap-1.5 rounded bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-white/70">
          {frame.videos[0]?.name ?? '—'}
        </div>
      </div>

      <div
        className="group relative h-2.5 shrink-0 cursor-pointer border-t border-border bg-background/50"
        role="slider"
        aria-label="Posição da reprodução"
        aria-valuemin={0}
        aria-valuemax={Math.round(ed.duration)}
        aria-valuenow={Math.round(pb.t)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') step(-ed.fps)
          if (e.key === 'ArrowRight') step(ed.fps)
        }}
        onPointerDown={(e) => {
          const el = e.currentTarget
          el.setPointerCapture(e.pointerId)
          const set = (ev: { clientX: number }) => {
            const r = el.getBoundingClientRect()
            pb.setT(((ev.clientX - r.left) / r.width) * ed.duration)
          }
          set(e)
          const move = (ev: PointerEvent) => set(ev)
          const up = () => {
            el.removeEventListener('pointermove', move)
            el.removeEventListener('pointerup', up)
          }
          el.addEventListener('pointermove', move)
          el.addEventListener('pointerup', up)
        }}
      >
        <div className="absolute inset-y-0 left-0 bg-primary/80" style={{ width: `${(pb.t / ed.duration) * 100}%` }} />
        {ed.markers.map((m) => (
          <span key={m.id} className="absolute top-0 h-full w-0.5 bg-warn/80" style={{ left: `${(m.t / ed.duration) * 100}%` }} />
        ))}
      </div>

      <footer className="flex h-11 shrink-0 items-center gap-2 px-2.5">
        <div className="flex items-baseline gap-1.5 font-mono">
          <span className="text-[14px] font-semibold tabular-nums text-primary">{fmtTime(pb.t, ed.fps)}</span>
          <span className="hidden text-[11px] text-muted-foreground tabular-nums @xs:inline">/ {fmtTime(ed.duration, ed.fps)}</span>
        </div>
        <div className="flex flex-1 items-center justify-center gap-0.5">
          <IconButton icon={SkipBack} label="Ir para o início" shortcut="Home" onClick={() => pb.setT(0)} />
          <IconButton icon={ChevronLeft} label="Quadro anterior" shortcut="←" onClick={() => step(-1)} />
          <button
            type="button"
            onClick={togglePlay}
            aria-label={pb.playing ? 'Pausar' : 'Reproduzir'}
            className="mx-1 flex size-8 items-center justify-center rounded-full bg-foreground text-background transition-transform hover:scale-105 active:scale-95"
          >
            {pb.playing ? <Pause className="size-4 fill-current" aria-hidden /> : <Play className="ml-0.5 size-4 fill-current" aria-hidden />}
          </button>
          <IconButton icon={ChevronRight} label="Próximo quadro" shortcut="→" onClick={() => step(1)} />
          <IconButton icon={SkipForward} label="Ir para o fim" shortcut="End" onClick={() => pb.setT(ed.duration)} />
        </div>
        <div className="flex items-center gap-0.5">
          <IconButton icon={Repeat} label="Repetir" active={loop} onClick={() => setLoop((l) => !l)} />
          <IconButton icon={muted ? VolumeX : Volume2} label={muted ? 'Ativar som' : 'Silenciar'} onClick={() => setMuted((m) => !m)} />
        </div>
      </footer>
    </section>
  )
}

function CompositionOverlay({ clip, t, width, height, fps }: { clip: Clip; t: number; width: number; height: number; fps: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !clip.code) return
    ctx.clearRect(0, 0, width, height)
    drawComposition(ctx, {
      code: clip.code,
      params: clip.params ?? {},
      t: Math.max(0, t - clip.start),
      duration: clip.duration,
      width,
      height,
      fps,
    })
  }, [clip.code, clip.duration, clip.params, clip.start, fps, height, t, width])

  return <canvas ref={canvasRef} width={width} height={height} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" />
}

function TextOverlay({ clip, t, k }: { clip: Clip; t: number; k: number }) {
  const p = clip.props
  const a = animState(clip, t)
  const x = valueAt(clip, 'x', p.x, t)
  const y = valueAt(clip, 'y', p.y, t)
  const sc = valueAt(clip, 'scale', p.scale, t) / 100
  const op = valueAt(clip, 'opacity', p.opacity, t) / 100
  const justify = p.align === 'left' ? 'flex-start' : p.align === 'right' ? 'flex-end' : 'center'
  return (
    <div
      className="pointer-events-none absolute inset-0 flex items-center px-[6%]"
      style={{ justifyContent: justify, transform: `translate(${x + a.dx}%, ${y + a.dy}%) scale(${sc * a.sc}) rotate(${p.rotation}deg)`, opacity: op * a.op }}
    >
      <div
        className="max-w-full whitespace-pre-wrap text-balance"
        style={{
          fontFamily: p.fontFamily === 'Geist' ? 'var(--font-geist-sans)' : p.fontFamily === 'Geist Mono' ? 'var(--font-geist-mono)' : p.fontFamily,
          fontSize: Math.max(8, p.fontSize * k),
          fontWeight: p.fontWeight,
          color: p.color,
          textAlign: p.align,
          lineHeight: 1.12,
          WebkitTextStroke: p.stroke ? `${Math.max(0.5, p.stroke * k * 0.8)}px rgba(0,0,0,.9)` : undefined,
          paintOrder: 'stroke fill',
          textShadow: '0 2px 10px rgba(0,0,0,.55)',
        }}
      >
        {clip.text ?? clip.name}
      </div>
    </div>
  )
}
