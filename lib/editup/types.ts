export type AspectId = '16:9' | '9:16' | '1:1' | '4:5' | '21:9' | 'custom'

export interface AspectDef {
  id: AspectId
  label: string
  w: number
  h: number
  hint: string
}

export const ASPECTS: AspectDef[] = [
  { id: '16:9', label: '16:9', w: 1920, h: 1080, hint: 'YouTube, TV' },
  { id: '9:16', label: '9:16', w: 1080, h: 1920, hint: 'Reels, TikTok, Shorts' },
  { id: '1:1', label: '1:1', w: 1080, h: 1080, hint: 'Feed quadrado' },
  { id: '4:5', label: '4:5', w: 1080, h: 1350, hint: 'Feed retrato' },
  { id: '21:9', label: '21:9', w: 2560, h: 1080, hint: 'Cinemascope' },
  { id: 'custom', label: 'Personalizado', w: 1600, h: 900, hint: 'Resolução livre' },
]

export type TrackKind = 'video' | 'audio' | 'subtitle' | 'motion' | 'effect'

export interface Track {
  id: string
  name: string
  short: string
  kind: TrackKind
  locked: boolean
  hidden: boolean
  muted: boolean
  solo: boolean
}

export interface Keyframe {
  id: string
  prop: string
  /** tempo relativo ao início do clipe, em segundos */
  t: number
  value: number
}

export interface ClipProps {
  scale: number
  x: number
  y: number
  rotation: number
  opacity: number
  cropT: number
  cropR: number
  cropB: number
  cropL: number
  speed: number
  reverse: boolean
  maskType: 'none' | 'linear' | 'circle' | 'rect' | 'text'
  maskFeather: number
  maskInvert: boolean
  exposure: number
  contrast: number
  saturation: number
  temperature: number
  tint: number
  volume: number
  fadeIn: number
  fadeOut: number
  denoise: boolean
  denoiseAmount: number
  fontFamily: string
  fontSize: number
  fontWeight: number
  color: string
  align: 'left' | 'center' | 'right'
  stroke: number
  animIn: string
  animOut: string
  animDuration: number
  easing: string
  intensity: number
  blend: string
}

export interface Clip {
  id: string
  trackId: string
  name: string
  kind: TrackKind
  start: number
  duration: number
  /** deslocamento dentro da mídia de origem */
  offset: number
  thumb?: string
  mediaId?: string
  linkId?: string
  text?: string
  color?: string
  transitionIn?: string
  ai?: 'pending' | 'accepted'
  aiBatch?: string
  keyframes: Keyframe[]
  props: ClipProps
}

export interface Marker {
  id: string
  t: number
  label: string
  kind: 'marker' | 'cut' | 'beat'
  ai?: boolean
  aiBatch?: string
}

export type LibraryKind =
  | 'folder'
  | 'video'
  | 'image'
  | 'audio'
  | 'motion'
  | 'text'
  | 'effect'
  | 'transition'
  | 'reference'
  | 'template'

export type SyncState = 'synced' | 'syncing' | 'cloud' | 'error'

export interface LibraryItem {
  id: string
  name: string
  kind: LibraryKind
  duration?: number
  thumb?: string
  parent?: string | null
  size?: string
  sync?: SyncState
  meta?: string
  aspect?: AspectId
  icon?: string
  sample?: string
}

export const LIBRARY_TABS = [
  'local',
  'dropbox',
  'motions',
  'textos',
  'audios',
  'efeitos',
  'transicoes',
  'referencias',
  'templates',
] as const
export type LibraryTab = (typeof LIBRARY_TABS)[number]

export const DEFAULT_PROPS: ClipProps = {
  scale: 100,
  x: 0,
  y: 0,
  rotation: 0,
  opacity: 100,
  cropT: 0,
  cropR: 0,
  cropB: 0,
  cropL: 0,
  speed: 1,
  reverse: false,
  maskType: 'none',
  maskFeather: 20,
  maskInvert: false,
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  volume: 0,
  fadeIn: 0,
  fadeOut: 0,
  denoise: false,
  denoiseAmount: 50,
  fontFamily: 'Geist',
  fontSize: 64,
  fontWeight: 700,
  color: '#ffffff',
  align: 'center',
  stroke: 0,
  animIn: 'Nenhuma',
  animOut: 'Nenhuma',
  animDuration: 0.4,
  easing: 'ease-out',
  intensity: 100,
  blend: 'Normal',
}

export function makeProps(patch: Partial<ClipProps> = {}): ClipProps {
  return { ...DEFAULT_PROPS, ...patch }
}

export function fmtTime(sec: number, fps = 30) {
  const s = Math.max(0, sec)
  const m = Math.floor(s / 60)
  const ss = Math.floor(s % 60)
  const ff = Math.floor((s - Math.floor(s)) * fps)
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}:${String(ff).padStart(2, '0')}`
}

export function fmtDuration(sec: number) {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`
}
