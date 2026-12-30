'use client'

import {useLayoutEffect, useMemo, useRef} from 'react'
import {AbsoluteFill, Audio, Img, Sequence, Video, staticFile, useCurrentFrame, useVideoConfig} from 'remotion'
import type {Clip, Track} from '../../lib/editup/types'
import {drawComposition} from '../../lib/composition/browser.mjs'
import {linearVolume} from '../../lib/editup/media-audio.mjs'
import {orderVisualClips, resolveClipPropsAtTime, resolveOverlayText} from '../../lib/editup/render-model.mjs'
import {isTextEffectId} from '../../lib/editup/text-effects.mjs'
import {TextEffectComposition} from './text-effect-components'

export type RenderMedia = {id: string; kind: 'video' | 'audio' | 'image'; src: string; hasAudio?: boolean}
export type RemotionCompositionProps = {
  clips: Clip[]
  tracks: Track[]
  media: RenderMedia[]
  width: number
  height: number
  staticAssets?: boolean
}

type VisualEntry = {clip: Clip; asset?: RenderMedia; hasSeparateAudio: boolean; audioMuted: boolean}
type CompositionLayers = {visual: VisualEntry[]; audio: Clip[]; mediaById: Map<string, RenderMedia>}

function sourceFor(media: RenderMedia, staticAssets: boolean) {
  return staticAssets ? staticFile(media.src) : media.src
}

function MotionCanvas({clip, width, height, fps}: {clip: Clip; width: number; height: number; fps: number}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frame = useCurrentFrame()
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context || !clip.code) return
    context.clearRect(0, 0, width, height)
    drawComposition(context, {code: clip.code, params: clip.params ?? {}, t: frame / fps, duration: clip.duration, width, height, fps})
  }, [clip.code, clip.duration, clip.params, fps, frame, height, width])
  return <canvas ref={canvasRef} width={width} height={height} aria-hidden="true" style={{position: 'absolute', inset: 0, zIndex: 2, width: '100%', height: '100%', pointerEvents: 'none'}} />
}

function CaptionMotion({clip, width, height, fps}: {clip: Clip; width: number; height: number; fps: number}) {
  const frame = useCurrentFrame()
  const params = clip.params ?? {}
  const time = frame / fps
  const timedWords = Array.isArray(params.words) ? params.words as {w: string; s: number; e: number}[] : []
  const plainWords = String(params.text ?? clip.name).split(/\s+/).filter(Boolean)
  const words = timedWords.length ? timedWords.map(item => ({text: item.w, start: item.s, end: item.e})) : plainWords.map((text, index) => ({text, start: index / plainWords.length * Math.max(0.1, clip.duration - 0.3), end: clip.duration}))
  const safePosition = ['upper','lower','left','right','center'].includes(String(params.position)) ? String(params.position) : typeof params.y === 'number' ? 'center' : 'lower'
  const position = safePosition === 'upper' ? '18%' : safePosition === 'center' ? '50%' : safePosition === 'left' || safePosition === 'right' ? '50%' : typeof params.y === 'number' ? `${params.y * 100}%` : '82%'
  const horizontal = safePosition === 'left' ? '22%' : safePosition === 'right' ? '78%' : '50%'
  const accent = typeof params.accent === 'string' ? params.accent : typeof params.highlight === 'string' ? params.highlight : '#ffd23f'
  const emphasis = Array.isArray(params.emphasis) ? params.emphasis.map(String) : []
  const style = typeof params.style === 'string' ? params.style : ''
  const fontSize = Math.max(18, typeof params.size === 'number' ? height * params.size : width * 0.045)
  return <AbsoluteFill style={{pointerEvents: 'none', alignItems: 'center', justifyContent: 'center'}}>
    <div style={{position: 'absolute', left: horizontal, top: position, transform: 'translate(-50%, -50%)', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: `${fontSize * 0.22}px`, maxWidth: safePosition === 'left' || safePosition === 'right' ? '38%' : '90%', padding: style === 'clean-bar' ? '0.18em 0.38em' : 0, borderRadius: 8, backgroundColor: style === 'clean-bar' ? 'rgba(0,0,0,0.74)' : 'transparent', color: typeof params.color === 'string' ? params.color : '#ffffff', fontFamily: 'Geist, sans-serif', fontSize, fontWeight: 800, lineHeight: 1.15, textAlign: 'center', textShadow: '0 2px 12px rgba(0,0,0,0.75)'}}>
      {words.map((word, index) => {
        const visible = time >= word.start
        const active = visible && time <= word.end
        const highlighted = active || emphasis.some(item => item.toLocaleLowerCase('pt-BR') === word.text.toLocaleLowerCase('pt-BR'))
        const age = Math.min(1, Math.max(0, (time - word.start) / 0.24))
        return <span key={`${word.text}-${index}`} style={{opacity: visible ? 1 : 0, color: highlighted ? accent : undefined, transform: active ? `scale(${1.12 - 0.12 * age})` : 'scale(1)', display: 'inline-block'}}>{word.text}</span>
      })}
    </div>
  </AbsoluteFill>
}

function GraphicMotion({clip, width, height, fps}: {clip: Clip; width: number; height: number; fps: number}) {
  const frame = useCurrentFrame()
  const params = clip.params ?? {}
  const progress = Math.min(1, frame / Math.max(1, fps * 0.32))
  const opacity = Math.min(1, progress * 1.5)
  const requestedPosition = params.safePosition
  const safePosition = ['upper','lower','left','right','center'].includes(String(requestedPosition)) ? String(requestedPosition) : ['lower-third','cta-banner'].includes(clip.templateId ?? '') ? 'lower' : 'center'
  const left = safePosition === 'left' ? '24%' : safePosition === 'right' ? '76%' : '50%'
  const top = safePosition === 'upper' ? '20%' : safePosition === 'lower' ? '80%' : '50%'
  const common = {position: 'absolute' as const, left, top, transform: `translate(-50%, -50%) scale(${0.92 + progress * 0.08})`, opacity, color: '#ffffff', fontFamily: 'Geist, sans-serif', textAlign: 'center' as const, pointerEvents: 'none' as const}
  if (clip.templateId === 'stat-counter') {
    const value = typeof params.value === 'number' ? params.value : 0
    const decimals = typeof params.decimals === 'number' ? params.decimals : 0
    const shown = (value * progress).toFixed(decimals)
    const label = typeof params.label === 'string' ? params.label : ''
    const prefix = typeof params.prefix === 'string' ? params.prefix : ''
    const suffix = typeof params.suffix === 'string' ? params.suffix : ''
    return <AbsoluteFill style={{pointerEvents: 'none'}}><div style={{...common, minWidth: '36%', padding: '0.28em 0.5em', borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.78)', fontSize: Math.max(28, width * 0.1), fontWeight: 900, lineHeight: 1.1}}>{prefix}{shown}{suffix}<div style={{marginTop: 8, fontSize: Math.max(14, width * 0.026), fontWeight: 600}}>{label}</div></div></AbsoluteFill>
  }
  const main = typeof params.text === 'string' ? params.text : typeof params.name === 'string' ? params.name : clip.name
  const secondary = typeof params.role === 'string' ? params.role : typeof params.subtitle === 'string' ? params.subtitle : ''
  const accent = typeof params.accent === 'string' ? params.accent : '#ffd23f'
  const lower = ['lower-third', 'cta-banner'].includes(clip.templateId ?? '')
  return <AbsoluteFill style={{pointerEvents: 'none'}}><div style={{...common, top: lower ? '78%' : '50%', maxWidth: '88%', padding: '0.22em 0.42em', borderRadius: 12, borderBottom: `4px solid ${accent}`, backgroundColor: lower ? 'rgba(0,0,0,0.78)' : 'rgba(0,0,0,0.64)', fontSize: Math.max(22, width * 0.075), fontWeight: 850, lineHeight: 1.15}}>{main}{secondary && <div style={{marginTop: 6, fontSize: Math.max(14, width * 0.028), fontWeight: 500}}>{secondary}</div>}</div></AbsoluteFill>
}

function MotionLayer({clip, width, height, fps}: {clip: Clip; width: number; height: number; fps: number}) {
  if (['caption', 'kinetic-caption'].includes(clip.templateId ?? '')) return <CaptionMotion clip={clip} width={width} height={height} fps={fps} />
  if (['stat-counter', 'lower-third', 'cta-banner', 'title-card'].includes(clip.templateId ?? '')) return <GraphicMotion clip={clip} width={width} height={height} fps={fps} />
  return <MotionCanvas clip={clip} width={width} height={height} fps={fps} />
}

function TextLayer({clip, width, height, fps}: {clip: Clip; width: number; height: number; fps: number}) {
  const frame = useCurrentFrame()
  const progress = Math.min(1, Math.max(0, frame / Math.max(1, clip.props.animDuration * fps)))
  const entered = clip.props.animIn === 'Fade' || clip.props.animIn === 'Zoom' || clip.props.animIn === 'Digitar' ? progress : 1
  const exitFrames = Math.max(1, clip.props.animDuration * fps)
  const remaining = Math.round(clip.duration * fps) - frame
  const exiting = clip.props.animOut !== 'Nenhuma' && remaining < exitFrames ? Math.max(0, remaining / exitFrames) : 1
  const alpha = Math.min(1, entered, exiting) * clip.props.opacity / 100
  const text = resolveOverlayText(clip)
  const scale = clip.props.scale / 100 * (clip.props.animIn === 'Zoom' ? 0.6 + 0.4 * progress : 1)
  const y = height * (clip.props.y / 100)
  const x = width * (clip.props.x / 100)
  return <AbsoluteFill style={{alignItems: clip.props.align === 'left' ? 'flex-start' : clip.props.align === 'right' ? 'flex-end' : 'center', justifyContent: 'center', pointerEvents: 'none'}}>
    <div style={{position: 'absolute', left: `calc(50% + ${x}px)`, top: `calc(50% + ${y}px)`, transform: `translate(-50%, -50%) scale(${scale}) rotate(${clip.props.rotation}deg)`, opacity: alpha, maxWidth: '88%', color: clip.color ?? clip.props.color, fontFamily: clip.props.fontFamily, fontSize: clip.props.fontSize * width / 1920, fontWeight: clip.props.fontWeight, lineHeight: 1.15, textAlign: clip.props.align, whiteSpace: 'pre-wrap', WebkitTextStroke: `${clip.props.stroke * width / 1920}px #000`, textShadow: '0 2px 14px #0009'}}>{text}</div>
  </AbsoluteFill>
}

function VisualClip({clip, asset, hasSeparateAudio, audioMuted, width, height, fps, staticAssets}: {clip: Clip; asset?: RenderMedia; hasSeparateAudio: boolean; audioMuted: boolean; width: number; height: number; fps: number; staticAssets: boolean}) {
  const frame = useCurrentFrame()
  const animatedClip = {...clip, props: resolveClipPropsAtTime(clip, frame / fps)}
  const transitionFrames = Math.max(1, Math.round(fps * 0.18))
  const enter = Math.min(1, frame / transitionFrames)
  const translate = clip.transitionIn === 'whip' ? (1 - enter) * width * 0.12 : 0
  const temperature = animatedClip.props.temperature || 0
  const filterId = 'temperature-' + clip.id.replace(/[^a-zA-Z0-9_-]/g, '_')
  const balance = temperature < 0 ? `url(#${filterId})` : ''
  const src = asset ? sourceFor(asset, staticAssets) : undefined
  return <AbsoluteFill style={{opacity: (clip.transitionIn === 'dip' ? enter : 1) * animatedClip.props.opacity / 100, transform: `translateX(${translate}px) scale(${clip.transitionIn === 'zoom' ? 1 + 0.12 * (1 - enter) : 1})`, clipPath: `inset(${animatedClip.props.cropT}% ${animatedClip.props.cropR}% ${animatedClip.props.cropB}% ${animatedClip.props.cropL}%)`, filter: `${balance} brightness(${1 + animatedClip.props.exposure / 100}) contrast(${1 + animatedClip.props.contrast / 100}) saturate(${1 + animatedClip.props.saturation / 100}) sepia(${Math.max(0, animatedClip.props.temperature) / 200}) hue-rotate(${animatedClip.props.tint * 0.5}deg)`}}>
    {temperature < 0 && <svg width="0" height="0" aria-hidden><filter id={filterId} colorInterpolationFilters="sRGB">
      <feComponentTransfer><feFuncR type="linear" slope={1 + temperature / 250} /><feFuncB type="linear" slope={1 - temperature / 250} /></feComponentTransfer>
    </filter></svg>}
    {src && asset?.kind === 'image'  && <Img src={src} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `translate(${animatedClip.props.x}%, ${animatedClip.props.y}%) scale(${animatedClip.props.scale / 100}) rotate(${animatedClip.props.rotation}deg)`}} />}
    {src && asset?.kind === 'video' && <Video src={src} startFrom={Math.max(0, Math.round(clip.offset * fps))} playbackRate={Math.max(0.1, animatedClip.props.speed)} muted={audioMuted || hasSeparateAudio} volume={linearVolume(animatedClip.props.volume)} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `translate(${animatedClip.props.x}%, ${animatedClip.props.y}%) scale(${animatedClip.props.scale / 100}) rotate(${animatedClip.props.rotation}deg)`}} />}
    {clip.transitionIn === 'flash' && enter < 1 && <AbsoluteFill style={{backgroundColor:'white', opacity:0.75 * (1 - enter)}} />}
    {clip.code && <MotionLayer clip={animatedClip} width={width} height={height} fps={fps} />}
    {!clip.code && isTextEffectId(clip.templateId) && <TextEffectComposition templateId={clip.templateId!} params={clip.params ?? {}} durationInFrames={Math.max(1, Math.round(clip.duration * fps))} />}
    {!clip.code && !isTextEffectId(clip.templateId) && ['subtitle', 'motion'].includes(clip.kind) && <TextLayer clip={animatedClip} width={width} height={height} fps={fps} />}
  </AbsoluteFill>
}

function AudioClip({clip, asset, staticAssets, fps}: {clip: Clip; asset?: RenderMedia; staticAssets: boolean; fps: number}) {
  if (!asset) return null
  const frame = useCurrentFrame()
  const animatedClip = {...clip, props: resolveClipPropsAtTime(clip, frame / fps)}
  const fadeIn = animatedClip.props.fadeIn > 0 ? Math.min(1, frame / Math.max(1, animatedClip.props.fadeIn * fps)) : 1
  const remaining = Math.round(clip.duration * fps) - frame
  const fadeOut = animatedClip.props.fadeOut > 0 ? Math.min(1, remaining / Math.max(1, animatedClip.props.fadeOut * fps)) : 1
  const volume = linearVolume(animatedClip.props.volume) * Math.min(fadeIn, fadeOut)
  return <Audio src={sourceFor(asset, staticAssets)} startFrom={Math.max(0, Math.round(clip.offset * fps))} playbackRate={Math.max(0.1, animatedClip.props.speed)} volume={volume} />
}

export function EditUpComposition({clips, tracks, media, width, height, staticAssets = false}: RemotionCompositionProps) {
  const {fps, durationInFrames} = useVideoConfig()
  const {visual, audio, mediaById} = useMemo<CompositionLayers>(() => {
    const trackById = new Map(tracks.map(track => [track.id, track]))
    const hidden = new Set(tracks.filter(track => track.hidden).map(track => track.id))
    const visible = clips.filter(clip => !hidden.has(clip.trackId))
    const mediaById = new Map(media.map(asset => [asset.id, asset]))
    const soloAudio = tracks.some(track => track.solo && !track.hidden && !track.muted && track.kind === 'audio')
    const audio = visible.filter(clip => clip.kind === 'audio' && !trackById.get(clip.trackId)?.muted && (!soloAudio || trackById.get(clip.trackId)?.solo))
    const linkedAudio = new Set(clips.filter(clip => clip.kind === 'audio' && clip.linkId).map(clip => clip.linkId))
    const visual = orderVisualClips(clips, tracks).map((clip: Clip): VisualEntry => ({
      clip,
      asset: clip.mediaId ? mediaById.get(clip.mediaId) : undefined,
      hasSeparateAudio: !!clip.linkId && linkedAudio.has(clip.linkId),
      audioMuted: !!trackById.get(clip.trackId)?.muted || (soloAudio && trackById.get(clip.trackId)?.kind !== 'audio'),
    }))
    return {visual, audio, mediaById}
  }, [clips, tracks, media])

  return <AbsoluteFill style={{backgroundColor: '#000'}}>
    {visual.map(({clip, asset, hasSeparateAudio, audioMuted}) => <Sequence key={clip.id} from={Math.max(0, Math.round(clip.start * fps))} durationInFrames={Math.max(1, Math.min(durationInFrames, Math.round(clip.duration * fps)))} layout="none">
      <VisualClip clip={clip} asset={asset} hasSeparateAudio={hasSeparateAudio} audioMuted={audioMuted} width={width} height={height} fps={fps} staticAssets={staticAssets} />
    </Sequence>)}
    {audio.map(clip => <Sequence key={clip.id} from={Math.max(0, Math.round(clip.start * fps))} durationInFrames={Math.max(1, Math.min(durationInFrames, Math.round(clip.duration * fps)))} layout="none">
      <AudioClip clip={clip} asset={clip.mediaId ? mediaById.get(clip.mediaId) : undefined} staticAssets={staticAssets} fps={fps} />
    </Sequence>)}
  </AbsoluteFill>
}
