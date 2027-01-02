'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  ASPECTS,
  type AspectId,
  type Clip,
  type ClipProps,
  type LibraryItem,
  type LibraryTab,
  type Marker,
  type Track,
  type TrackKind,
  makeProps,
  uid,
} from './types'
import {
  INITIAL_TRACKS,
} from './mock-data'
import { hasAudioTrack } from '../audio-track.mjs'
import {DEFAULT_MODEL} from '../openai/model-config.mjs'
import { applyOps } from '../engine/engine.mjs'
import {isTextEffectId, normalizeTextEffectParams, TEXT_EFFECT_BY_ID} from './text-effects.mjs'
import { saveStudio, loadStudio, listStudios, deleteStudio, type SavedStudio } from './persistence'

export type InspectorTab = 'props' | 'code'
export type SaveStatus = 'saved' | 'saving' | 'unsaved'
export type PreviewQuality = 'Completa' | '1/2' | '1/4' | 'Rascunho'

interface HistoryState {
  present: Clip[]
  past: Clip[][]
  future: Clip[][]
}

interface UIState {
  projectName: string
  dirty: boolean
  autosave: boolean
  saveStatus: SaveStatus
  lastSaved: string
  aspect: AspectId
  custom: { w: number; h: number }
  fps: number
  selection: string[]
  snapping: boolean
  zoom: number
  libOpen: boolean
  libTab: LibraryTab
  libW: number
  copOpen: boolean
  copW: number
  inspOpen: boolean
  inspW: number
  inspTab: InspectorTab
  monWPortrait: number
  monWLandscape: number
  tlH: number
  dialog: null | 'export' | 'settings' | 'projects' | 'autoedit'
  settingsSection: string
  safeGuides: boolean
  previewZoom: number
  previewQuality: PreviewQuality
  aiModel: string
}

const INITIAL_UI: UIState = {
  projectName: 'Novo projeto',
  dirty: false,
  autosave: true,
  saveStatus: 'saved',
  lastSaved: '',
  aspect: '16:9',
  custom: { w: 1600, h: 900 },
  fps: 30,
  selection: [],
  snapping: true,
  zoom: 26,
  libOpen: true,
  libTab: 'local',
  libW: 300,
  copOpen: true,
  copW: 380,
  inspOpen: true,
  inspW: 300,
  inspTab: 'props',
  monWPortrait: 430,
  monWLandscape: 760,
  tlH: 300,
  dialog: null,
  settingsSection: 'ollama',
  safeGuides: false,
  previewZoom: 1,
  previewQuality: 'Completa',
  aiModel: DEFAULT_MODEL,
}

export function libraryKindToTrack(item: LibraryItem): TrackKind | null {
  if (item.textEffectId) return isTextEffectId(item.textEffectId) ? 'motion' : null
  switch (item.kind) {
    case 'video':
    case 'image':
    case 'template':
    case 'reference':
      return 'video'
    case 'audio':
      return 'audio'
    case 'motion':
      return 'motion'
    case 'text':
      return item.name.toLowerCase().includes('legenda') ? 'subtitle' : 'motion'
    case 'effect':
      return 'effect'
    default:
      return null
  }
}

export function resolveOverlap(
  clips: Clip[],
  moved: Clip,
  original?: Clip,
): Clip {
  const others = clips
    .filter((c) => c.trackId === moved.trackId && c.id !== moved.id)
    .sort((a, b) => a.start - b.start)
  const overlaps = (s: number) =>
    others.some((o) => s < o.start + o.duration - 0.001 && s + moved.duration > o.start + 0.001)
  if (!overlaps(moved.start)) return moved
  const candidates = [0, ...others.map((o) => o.start + o.duration), ...others.map((o) => o.start - moved.duration)]
    .filter((s) => s >= 0 && !overlaps(s))
    .sort((a, b) => Math.abs(a - moved.start) - Math.abs(b - moved.start))
  if (candidates.length) return { ...moved, start: candidates[0] }
  return original ?? moved
}

interface EditorApi extends UIState {
  clips: Clip[]
  media: MediaAsset[]
  importFiles: (files: File[]) => Promise<MediaAsset[]>
  projects: () => Promise<SavedStudio[]>
  openProject: (id: string) => Promise<void>
  newProject: (aspect: AspectId) => void
  removeProject: (id: string) => Promise<void>
  tracks: Track[]
  markers: Marker[]
  duration: number
  timelineLength: number
  canUndo: boolean
  canRedo: boolean
  portrait: boolean
  dims: { w: number; h: number }
  selectedClips: Clip[]
  set: (patch: Partial<UIState>) => void
  setSelection: (ids: string[], additive?: boolean) => void
  mutate: (fn: (c: Clip[]) => Clip[], key?: string) => void
  live: (fn: (c: Clip[]) => Clip[]) => void
  snapshot: () => void
  undo: () => void
  redo: () => void
  updateClips: (ids: string[], patch: Partial<Clip> | ((c: Clip) => Partial<Clip>), key?: string) => void
  updateProps: (ids: string[], patch: Partial<ClipProps>) => void
  toggleKeyframe: (clipId: string, prop: string, t: number, value: number) => void
  removeKeyframe: (clipId: string, kfId: string) => void
  splitAt: (t: number, onlyIds?: string[]) => void
  deleteSelected: () => void
  unlinkClips: (ids: string[]) => void
  duplicateSelected: () => void
  addFromLibrary: (items: LibraryItem[], t: number, trackId?: string) => void
  addMarker: (t: number, label?: string) => void
  removeMarker: (id: string) => void
  updateTrack: (id: string, patch: Partial<Track>) => void
  addTrack: (kind: TrackKind) => void
  applyAIBatch: (batchId: string, clips: Clip[], markers: Marker[]) => void
  resolveBatch: (batchId: string, decision: 'accepted' | 'rejected' | 'undone') => void
  save: () => Promise<void>
  setAspect: (id: AspectId) => void
  /** Estado completo do projeto lido de refs: sempre atual, mesmo entre chamadas sequenciais do agente. */
  saveAutoEditVersion: () => Promise<void>
  exportCurrent: (signal?: AbortSignal, targetLufs?: number, reviewVisuals?: boolean, deferDownloadForFixes?: boolean) => Promise<import('./export').VisualReviewReport|undefined>
  getProject: () => EngineProject
  /** Único caminho de escrita da IA: mesmas operações e mesmo motor da interface manual. */
  applyEngineOps: (ops: unknown[], meta: { runId: string; label?: string }) => EngineResult
  /** Restaura o projeto ao estado anterior a uma execução do agente. */
  revertRun: (runId: string) => boolean
  hasRun: (runId: string) => boolean
}

export interface EngineProject {
  clips: Clip[]
  tracks: Track[]
  markers: Marker[]
  aspect: AspectId
  fps: number
  media: { id: string; name: string; kind: 'video' | 'audio' | 'image'; duration: number; hasAudio: boolean }[]
}
export interface EngineResult {
  ok: boolean
  error?: string
  results: Record<string, unknown>[]
  failedAt?: number
}

export interface MediaAsset { id: string; name: string; kind: 'video' | 'audio' | 'image'; duration: number; hasAudio: boolean; file: File; url: string }

const Ctx = createContext<EditorApi | null>(null)

export function useEditor() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useEditor fora do provider')
  return v
}

/* ---------------- Reprodução (contexto separado p/ evitar re-render geral) ---------------- */

interface PlaybackApi {
  t: number
  playing: boolean
  setT: (t: number) => void
  setPlaying: (p: boolean) => void
  toggle: () => void
}
const PlayCtx = createContext<PlaybackApi | null>(null)
export function usePlayback() {
  const v = useContext(PlayCtx)
  if (!v) throw new Error('usePlayback fora do provider')
  return v
}

/** Controles estáveis: não re-renderizam a cada quadro de reprodução. */
interface PlaybackControls {
  getT: () => number
  setT: (t: number) => void
  setPlaying: (p: boolean) => void
  toggle: () => void
}
const PlayCtrlCtx = createContext<PlaybackControls | null>(null)
export function usePlaybackControls() {
  const v = useContext(PlayCtrlCtx)
  if (!v) throw new Error('usePlaybackControls fora do provider')
  return v
}

function PlaybackProvider({ duration, children }: { duration: number; children: ReactNode }) {
  const [t, setTState] = useState(0)
  const [playing, setPlaying] = useState(false)
  const tRef = useRef(t)
  const durRef = useRef(duration)
  durRef.current = duration

  const setT = useCallback((v: number) => {
    const c = Math.max(0, Math.min(v, durRef.current))
    tRef.current = c
    setTState(c)
  }, [])

  const toggle = useCallback(() => {
    setPlaying((p) => {
      if (!p && tRef.current >= durRef.current - 0.05) {
        tRef.current = 0
        setTState(0)
      }
      return !p
    })
  }, [])

  const value = useMemo(() => ({ t, playing, setT, setPlaying, toggle }), [t, playing, setT, toggle])
  const controls = useMemo(() => ({ getT: () => tRef.current, setT, setPlaying, toggle }), [setT, toggle])
  return (
    <PlayCtrlCtx.Provider value={controls}>
      <PlayCtx.Provider value={value}>{children}</PlayCtx.Provider>
    </PlayCtrlCtx.Provider>
  )
}

/* ---------------- Provider principal ---------------- */

export function EditorProvider({ children }: { children: ReactNode }) {
  const [ui, setUi] = useState<UIState>(INITIAL_UI)
  const [hist, setHist] = useState<HistoryState>({ present: [], past: [], future: [] })
  const [media, setMedia] = useState<MediaAsset[]>([])
  const projectId = useRef(uid('project'))
  const sourceRevision = useRef<SavedStudio['sourceRevision']>(undefined)
  const clipsRef = useRef<Clip[]>([])
  const mediaRef = useRef<MediaAsset[]>([])
  const tracksRef = useRef<Track[]>(INITIAL_TRACKS)
  const markersRef = useRef<Marker[]>([])
  clipsRef.current = hist.present
  mediaRef.current = media
  const [tracks, setTracks] = useState<Track[]>(INITIAL_TRACKS)
  const [markers, setMarkers] = useState<Marker[]>([])
  const lastKey = useRef<{ key: string; at: number } | null>(null)

  tracksRef.current = tracks
  markersRef.current = markers
  const set = useCallback((patch: Partial<UIState>) => setUi((u) => ({ ...u, ...patch })), [])
  const markDirty = useCallback(() => setUi((u) => (u.dirty && u.saveStatus === 'unsaved' ? u : { ...u, dirty: true, saveStatus: 'unsaved' })), [])

  const mutate = useCallback((fn: (c: Clip[]) => Clip[], key?: string) => {
    const now = Date.now()
    const coalesce = !!key && lastKey.current?.key === key && now - lastKey.current.at < 700
    lastKey.current = key ? { key, at: now } : null
    setHist((h) => {
      const next = fn(h.present)
      if (next === h.present) return h
      return { present: next, past: coalesce ? h.past : [...h.past.slice(-60), h.present], future: [] }
    })
    markDirty()
  }, [markDirty])

  const live = useCallback((fn: (c: Clip[]) => Clip[]) => {
    setHist((h) => ({ ...h, present: fn(h.present) }))
    markDirty()
  }, [markDirty])

  const snapshot = useCallback(() => {
    lastKey.current = null
    setHist((h) => ({ ...h, past: [...h.past.slice(-60), h.present], future: [] }))
  }, [])

  const undo = useCallback(() => {
    lastKey.current = null
    setHist((h) => {
      if (!h.past.length) return h
      const prev = h.past[h.past.length - 1]
      return { present: prev, past: h.past.slice(0, -1), future: [h.present, ...h.future] }
    })
    markDirty()
  }, [markDirty])

  const redo = useCallback(() => {
    lastKey.current = null
    setHist((h) => {
      if (!h.future.length) return h
      const [n, ...rest] = h.future
      return { present: n, past: [...h.past, h.present], future: rest }
    })
    markDirty()
  }, [markDirty])

  const clips = hist.present

  const setSelection = useCallback((ids: string[], additive = false) => {
    setUi((u) => {
      if (!additive) return { ...u, selection: ids }
      const s = new Set(u.selection)
      ids.forEach((id) => (s.has(id) ? s.delete(id) : s.add(id)))
      return { ...u, selection: [...s] }
    })
  }, [])

  const updateClips = useCallback(
    (ids: string[], patch: Partial<Clip> | ((c: Clip) => Partial<Clip>), key?: string) => {
      const set = new Set(ids)
      mutate(
        (cs) => cs.map((c) => (set.has(c.id) ? { ...c, ...(typeof patch === 'function' ? patch(c) : patch) } : c)),
        key,
      )
    },
    [mutate],
  )

  const updateProps = useCallback(
    (ids: string[], patch: Partial<ClipProps>) => {
      const set = new Set(ids)
      mutate(
        (cs) => cs.map((c) => (set.has(c.id) ? { ...c, props: { ...c.props, ...patch } } : c)),
        `props:${ids.join(',')}:${Object.keys(patch).join(',')}`,
      )
    },
    [mutate],
  )

  const toggleKeyframe = useCallback(
    (clipId: string, prop: string, t: number, value: number) => {
      mutate((cs) =>
        cs.map((c) => {
          if (c.id !== clipId) return c
          const rel = +(t - c.start).toFixed(2)
          if (rel < 0 || rel > c.duration) return c
          const existing = c.keyframes.find((k) => k.prop === prop && Math.abs(k.t - rel) < 0.08)
          return {
            ...c,
            keyframes: existing
              ? c.keyframes.filter((k) => k.id !== existing.id)
              : [...c.keyframes, { id: uid('kf'), prop, t: rel, value }],
          }
        }),
      )
    },
    [mutate],
  )

  const removeKeyframe = useCallback(
    (clipId: string, kfId: string) =>
      mutate((cs) => cs.map((c) => (c.id === clipId ? { ...c, keyframes: c.keyframes.filter((k) => k.id !== kfId) } : c))),
    [mutate],
  )

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks])

  const splitAt = useCallback(
    (t: number, onlyIds?: string[]) => {
      const newSel: string[] = []
      const suffixLinks = new Map<string, string>()
      const compute = (cs: Clip[]) => {
        const requested = new Set(onlyIds ?? ui.selection)
        for (const clip of cs) {
          if (clip.linkId && requested.has(clip.id)) {
            cs.filter((item) => item.linkId === clip.linkId).forEach((item) => requested.add(item.id))
          }
        }
        const hasSel = !!onlyIds || cs.some((c) => requested.has(c.id) && t > c.start && t < c.start + c.duration)
        const lockedLinks = new Set(cs.filter((clip) => clip.linkId && cs.some((item) => item.linkId === clip.linkId && trackById.get(item.trackId)?.locked)).map((clip) => clip.linkId))
        const out: Clip[] = []
        for (const c of cs) {
          const eligible = (hasSel ? requested.has(c.id) : true) && t > c.start + 0.05 && t < c.start + c.duration - 0.05 && !trackById.get(c.trackId)?.locked && !(c.linkId && lockedLinks.has(c.linkId))
          if (!eligible) {
            out.push(c)
            continue
          }
          const rel = t - c.start
          const suffixLink = c.linkId
            ? suffixLinks.get(c.linkId) ?? uid('link')
            : undefined
          if (c.linkId && !suffixLinks.has(c.linkId)) suffixLinks.set(c.linkId, suffixLink!)
          const second: Clip = {
            ...c,
            id: uid('c'),
            ...(suffixLink ? { linkId: suffixLink } : {}),
            start: t,
            duration: +(c.duration - rel).toFixed(3),
            offset: c.offset + rel * c.props.speed,
            transitionIn: undefined,
            keyframes: c.keyframes.filter((k) => k.t >= rel).map((k) => ({ ...k, id: uid('kf'), t: k.t - rel })),
          }
          out.push({ ...c, duration: +rel.toFixed(3), keyframes: c.keyframes.filter((k) => k.t < rel) }, second)
          newSel.push(second.id)
        }
        return out
      }
      const next = compute(clips)
      if (!newSel.length) return
      mutate(() => next)
      setUi((u) => ({ ...u, selection: newSel }))
    },
    [mutate, clips, ui.selection, trackById],
  )

  const deleteSelected = useCallback(() => {
    const requested = new Set(ui.selection)
    for (const clip of clips) {
      if (clip.linkId && requested.has(clip.id)) {
        clips.filter((item) => item.linkId === clip.linkId).forEach((item) => requested.add(item.id))
      }
    }
    const blocked = new Set(clips.filter((clip) => requested.has(clip.id) && trackById.get(clip.trackId)?.locked)
      .flatMap((clip) => clip.linkId ? clips.filter((item) => item.linkId === clip.linkId).map((item) => item.id) : [clip.id]))
    mutate((cs) => cs.filter((c) => !requested.has(c.id) || blocked.has(c.id)))
    setUi((u) => ({ ...u, selection: [] }))
  }, [mutate, ui.selection, trackById, clips])

  const unlinkClips = useCallback((ids: string[]) => {
    const selected = new Set(ids)
    const links = new Set(clips.filter((clip) => selected.has(clip.id)).map((clip) => clip.linkId).filter(Boolean))
    if (!links.size) return
    mutate((cs) => cs.map((clip) => {
      if (!clip.linkId || !links.has(clip.linkId)) return clip
      const unlinked = { ...clip }
      delete unlinked.linkId
      return unlinked
    }))
  }, [mutate, clips])

  const duplicateSelected = useCallback(() => {
    const sel = new Set(ui.selection)
    const ids: string[] = []
    const add: Clip[] = []
    const duplicatedLinks = new Map<string, string>()
    for (const c of clips.filter((c) => sel.has(c.id))) {
      const linkId = c.linkId ? duplicatedLinks.get(c.linkId) ?? uid('link') : undefined
      if (c.linkId && !duplicatedLinks.has(c.linkId)) duplicatedLinks.set(c.linkId, linkId!)
      const copy = resolveOverlap([...clips, ...add], { ...c, ...(linkId ? { linkId } : {}), id: uid('c'), start: c.start + c.duration, keyframes: c.keyframes.map((k) => ({ ...k, id: uid('kf') })) })
      add.push(copy)
      ids.push(copy.id)
    }
    if (!add.length) return
    mutate((cs) => [...cs, ...add])
    setUi((u) => ({ ...u, selection: ids }))
  }, [mutate, clips, ui.selection])

  const addFromLibrary = useCallback(
    (items: LibraryItem[], t: number, trackId?: string) => {
      const added: string[] = []
      let nextTracks = tracks
      const compute = (cs: Clip[]) => {
        let list = cs
        let cursor = t
        for (const item of items) {
          if (item.kind === 'transition') {
            const target = list.find((c) => c.kind === 'video' && cursor >= c.start - 0.5 && cursor <= c.start + c.duration)
            if (target) list = list.map((c) => (c.id === target.id ? { ...c, transitionIn: item.name } : c))
            continue
          }
          const kind = libraryKindToTrack(item)
          if (!kind) continue
          const textEffectParams = item.textEffectId
            ? normalizeTextEffectParams(item.textEffectId as 'E002' | 'E003' | 'E007', item.params ?? TEXT_EFFECT_BY_ID.get(item.textEffectId as 'E002' | 'E003' | 'E007')?.defaultParams)
            : undefined
          if (item.textEffectId && !textEffectParams) continue
          const wanted = trackId && trackById.get(trackId)?.kind === kind ? trackId : undefined
          const track =
            (wanted && trackById.get(wanted)) ||
            tracks.find((tr) => tr.kind === kind && !tr.locked && (kind !== 'video' || tr.id === 'v1')) ||
            tracks.find((tr) => tr.kind === kind)
          if (!track || track.locked) continue
          const asset = mediaRef.current.find(a => a.id === item.id)
          if (['video','audio'].includes(kind) && !asset) continue
          const dur = asset?.duration ?? Math.min(item.duration ?? 4, kind === 'audio' ? 30 : 12)
          const base: Clip = {
            id: uid('c'),
            trackId: track.id,
            name: item.name,
            kind,
            start: cursor,
            duration: dur,
            offset: 0,
            thumb: asset?.kind === 'image' ? asset.url : item.thumb,
            mediaId: asset?.id,
            text: item.sample && kind !== 'video' ? item.sample : undefined,
            templateId: textEffectParams ? item.textEffectId : undefined,
            params: textEffectParams ?? undefined,
            keyframes: [],
            props: makeProps(kind === 'subtitle' ? { fontSize: 54, fontWeight: 800, stroke: 3, y: 34 } : kind === 'effect' ? { intensity: 60 } : {}),
          }
          const placed = resolveOverlap(list, base)
          if (asset?.kind === 'video' && asset.hasAudio) {
            const linkId = uid('link')
            const linkedPicture = { ...placed, linkId }
            let audioTrack = nextTracks.find(tr => tr.kind === 'audio' && !tr.locked && !list.some(c => c.trackId === tr.id && c.start < placed.start + placed.duration && c.start + c.duration > placed.start))
            if (!audioTrack) {
              const number = nextTracks.filter(tr => tr.kind === 'audio').length + 1
              audioTrack = { id: uid('t'), name: `Áudio ${number}`, short: `A${number}`, kind: 'audio', locked: false, hidden: false, muted: false, solo: false }
              nextTracks = [...nextTracks, audioTrack]
            }
            list = [...list, linkedPicture, {
              ...placed, id: uid('c'), trackId: audioTrack.id, kind: 'audio', linkId,
              name: `${item.name} · áudio`, thumb: undefined,
            }]
            added.push(placed.id)
          } else {
            list = [...list, placed]
            added.push(placed.id)
          }
          cursor = placed.start + placed.duration
        }
        return list
      }
      const next = compute(clips)
      if (nextTracks !== tracks) {
        tracksRef.current = nextTracks
        setTracks(nextTracks)
      }
      mutate(() => next)
      if (added.length) setUi((u) => ({ ...u, selection: added }))
    },
    [mutate, clips, tracks, trackById, media],
  )

  const addMarker = useCallback((t: number, label = 'Marcador') => {
    setMarkers((m) => [...m, { id: uid('mk'), t, label, kind: 'marker' }])
    markDirty()
  }, [markDirty])

  const removeMarker = useCallback((id: string) => {
    setMarkers((m) => m.filter((x) => x.id !== id))
    markDirty()
  }, [markDirty])

  const updateTrack = useCallback((id: string, patch: Partial<Track>) => {
    setTracks((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)))
    markDirty()
  }, [markDirty])

  const addTrack = useCallback((kind: TrackKind) => {
    setTracks((ts) => {
      const same = ts.filter((t) => t.kind === kind)
      const n = same.length + 1
      const labels: Record<TrackKind, [string, string]> = {
        video: ['Vídeo', 'V'],
        audio: ['Áudio', 'A'],
        subtitle: ['Legendas', 'S'],
        motion: ['Motion', 'M'],
        effect: ['Efeitos', 'FX'],
      }
      const nt: Track = { id: uid('t'), name: `${labels[kind][0]} ${n}`, short: `${labels[kind][1]}${n}`, kind, locked: false, hidden: false, muted: false, solo: false }
      const lastIdx = ts.map((t) => t.kind).lastIndexOf(kind)
      const copy = [...ts]
      copy.splice(kind === 'video' ? Math.max(0, ts.findIndex((t) => t.kind === 'video')) : lastIdx + 1, 0, nt)
      return copy
    })
    markDirty()
  }, [markDirty])

  const applyAIBatch = useCallback(
    (batchId: string, newClips: Clip[], newMarkers: Marker[]) => {
      mutate((cs) => {
        let list = cs
        for (const c of newClips) list = [...list, resolveOverlap(list, { ...c, ai: 'pending', aiBatch: batchId })]
        return list
      })
      setMarkers((m) => [...m, ...newMarkers.map((x) => ({ ...x, ai: true, aiBatch: batchId }))])
    },
    [mutate],
  )

  const resolveBatch = useCallback(
    (batchId: string, decision: 'accepted' | 'rejected' | 'undone') => {
      if (decision === 'accepted') {
        mutate((cs) => cs.map((c) => (c.aiBatch === batchId ? { ...c, ai: 'accepted' as const } : c)))
      } else {
        mutate((cs) => cs.filter((c) => c.aiBatch !== batchId))
        setMarkers((m) => m.filter((x) => x.aiBatch !== batchId))
      }
    },
    [mutate],
  )

  const importFiles = useCallback(async (files: File[]) => {
    const created: MediaAsset[] = []
    for (const file of files) {
      const kind = file.type.startsWith('audio/') ? 'audio' : file.type.startsWith('image/') ? 'image' : 'video'
      const url = URL.createObjectURL(file)
      let duration = 5
      const hasAudio = kind === 'video' ? (await hasAudioTrack(file).catch(() => undefined)) ?? true : kind === 'audio'
      if (kind !== 'image') {
        try {
          duration = await new Promise<number>((resolve, reject) => {
            const el = document.createElement(kind === 'audio' ? 'audio' : 'video')
            el.preload = 'metadata'
            el.onloadedmetadata = () => resolve(Number.isFinite(el.duration) ? el.duration : 0)
            el.onerror = reject
            el.src = url
          })
        } catch { URL.revokeObjectURL(url); throw Error(`Não foi possível ler ${file.name}.`) }
      }
      created.push({ id: uid('asset'), name: file.name, kind, duration, hasAudio, file, url })
    }
    mediaRef.current = [...mediaRef.current, ...created]
    setMedia(mediaRef.current)
    markDirty()
    return created
  }, [markDirty])

  const save = useCallback(async () => {
    setUi(u => ({ ...u, saveStatus: 'saving' }))
    const row: SavedStudio = { id: projectId.current, name: ui.projectName, date: Date.now(), aspect: ui.aspect,
      fps:ui.fps, custom:ui.custom, sourceRevision:sourceRevision.current,
      clips: clipsRef.current, tracks: tracksRef.current, markers: markersRef.current,
      media: mediaRef.current.map(({ url, ...asset }) => asset) }
    try {
      await saveStudio(row)
      setUi(u => ({ ...u, saveStatus: 'saved', dirty: false, lastSaved: new Date().toLocaleTimeString('pt-BR', {hour:'2-digit',minute:'2-digit'}) }))
    } catch (error) {
      setUi(u => ({ ...u, saveStatus: 'unsaved' }))
      throw error
    }
  }, [ui.projectName, ui.aspect, ui.fps, ui.custom])
  useEffect(() => {
    if (!ui.autosave || ui.saveStatus !== 'unsaved') return
    const timer = setTimeout(() => { save().catch(() => {}) }, 2500)
    return () => clearTimeout(timer)
  }, [ui.autosave, ui.saveStatus, save, hist.present, tracks, markers, media])
  const projects = useCallback(() => listStudios(), [])
  const removeProject = useCallback((id: string) => deleteStudio(id).then(() => {}), [])
  const openProject = useCallback(async (id: string) => {
    const data = await loadStudio(id)
    if (!data) throw Error('Projeto não encontrado.')
    mediaRef.current.forEach(a => URL.revokeObjectURL(a.url))
    projectId.current = id
    sourceRevision.current = data.sourceRevision
    setMedia(data.media.map(a => ({ ...a, url: URL.createObjectURL(a.file) })))
    setHist({ present: data.clips, past: [], future: [] })
    setTracks(data.tracks); setMarkers(data.markers)
    setUi(u => ({ ...u, projectName: data.name, aspect: data.aspect as AspectId, fps:data.fps ?? INITIAL_UI.fps, custom:data.custom ?? INITIAL_UI.custom, selection: [], dialog: null, dirty: false, saveStatus: 'saved' }))
  }, [])
  const newProject = useCallback((aspect: AspectId) => {
    mediaRef.current.forEach(a => URL.revokeObjectURL(a.url))
    projectId.current = uid('project')
    sourceRevision.current = undefined
    setMedia([]); setHist({present: [], past: [], future: []}); setTracks(INITIAL_TRACKS); setMarkers([])
    setUi(u => ({ ...u, projectName: 'Novo projeto', aspect, fps:INITIAL_UI.fps, custom:INITIAL_UI.custom, selection: [], dialog: null, dirty: true, saveStatus: 'unsaved' }))
  }, [])

  const setAspect = useCallback((id: AspectId) => set({ aspect: id }), [set])

  const uiRef = useRef(ui)
  uiRef.current = ui
  const checkpoints = useRef(new Map<string, EngineProject>())
  const activeRun = useRef<string | null>(null)

  const getProject = useCallback((): EngineProject => ({
    clips: clipsRef.current,
    tracks: tracksRef.current,
    markers: markersRef.current,
    aspect: uiRef.current.aspect,
    fps: uiRef.current.fps,
    media: mediaRef.current.map(({ id, name, kind, duration, hasAudio }) => ({ id, name, kind, duration, hasAudio })),
  }), [])

  const applyEngineOps = useCallback((ops: unknown[], meta: { runId: string; label?: string }): EngineResult => {
    const before = getProject()
    const out = applyOps(before, ops) as { ok: boolean; state: EngineProject; error?: string; results: Record<string, unknown>[]; failedAt?: number }
    if (!out.ok) return { ok: false, error: out.error, results: out.results, failedAt: out.failedAt }
    const created = new Set(out.results.flatMap((r) => (Array.isArray(r.created) ? (r.created as string[]) : [])))
    const nextClips = out.state.clips.map((c) => (created.has(c.id) ? { ...c, ai: 'pending' as const, aiBatch: meta.runId } : c))
    const firstOfRun = activeRun.current !== meta.runId
    if (firstOfRun) checkpoints.current.set(meta.runId, before)
    activeRun.current = meta.runId
    clipsRef.current = nextClips
    tracksRef.current = out.state.tracks
    markersRef.current = out.state.markers
    lastKey.current = null
    setHist((h) => ({ present: nextClips, past: firstOfRun ? [...h.past.slice(-60), h.present] : h.past, future: [] }))
    setTracks(out.state.tracks)
    setMarkers(out.state.markers)
    if (out.state.aspect !== uiRef.current.aspect) {
      uiRef.current = { ...uiRef.current, aspect: out.state.aspect }
      setUi((u) => ({ ...u, aspect: out.state.aspect }))
    }
    markDirty()
    return { ok: true, results: out.results }
  }, [getProject, markDirty])

  const hasRun = useCallback((runId: string) => checkpoints.current.has(runId), [])

  const revertRun = useCallback((runId: string) => {
    const before = checkpoints.current.get(runId)
    if (!before) return false
    clipsRef.current = before.clips
    tracksRef.current = before.tracks
    markersRef.current = before.markers
    lastKey.current = null
    setHist((h) => ({ present: before.clips, past: [...h.past.slice(-60), h.present], future: [] }))
    setTracks(before.tracks)
    setMarkers(before.markers)
    uiRef.current = { ...uiRef.current, aspect: before.aspect }
    setUi((u) => ({ ...u, aspect: before.aspect, selection: [] }))
    checkpoints.current.delete(runId)
    if (activeRun.current === runId) activeRun.current = null
    markDirty()
    return true
  }, [markDirty])

  const aspectDef = ASPECTS.find((a) => a.id === ui.aspect)!
  const dims = ui.aspect === 'custom' ? ui.custom : { w: aspectDef.w, h: aspectDef.h }
  const portrait = dims.h > dims.w

  const duration = useMemo(() => Math.max(1, ...clips.map((c) => c.start + c.duration)), [clips])
  const timelineLength = Math.max(60, Math.ceil(duration + 10))
  const selectedClips = useMemo(() => clips.filter((c) => ui.selection.includes(c.id)), [clips, ui.selection])

  const value: EditorApi = {
    ...ui,
    clips,
    media, importFiles, projects, openProject, newProject, removeProject,
    tracks,
    markers,
    duration,
    timelineLength,
    canUndo: hist.past.length > 0,
    canRedo: hist.future.length > 0,
    portrait,
    dims,
    selectedClips,
    set,
    setSelection,
    mutate,
    live,
    snapshot,
    undo,
    redo,
    updateClips,
    updateProps,
    toggleKeyframe,
    removeKeyframe,
    splitAt,
    deleteSelected,
    unlinkClips,
    duplicateSelected,
    addFromLibrary,
    addMarker,
    removeMarker,
    updateTrack,
    addTrack,
    applyAIBatch,
    resolveBatch,
    save,
    setAspect,
    saveAutoEditVersion: async () => {
      await saveStudio({id:uid('version'), name:uiRef.current.projectName + ' · antes do AutoEdit',
        date:Date.now(), aspect:uiRef.current.aspect, fps:uiRef.current.fps, custom:uiRef.current.custom, sourceRevision:sourceRevision.current, clips:clipsRef.current, tracks:tracksRef.current,
        markers:markersRef.current, media:mediaRef.current.map(({url,...asset}) => asset)})
    },
    exportCurrent: async (signal, targetLufs, reviewVisuals, deferDownloadForFixes) => {
      const current = uiRef.current
      const size = current.aspect === 'custom' ? current.custom : ASPECTS.find(a => a.id === current.aspect)!
      const {exportStudio} = await import('./export')
  return exportStudio({aspect:current.aspect, fps:current.fps, width:size.w, height:size.h,
  clips:clipsRef.current, tracks:tracksRef.current, media:mediaRef.current, name:current.projectName}, signal, targetLufs, reviewVisuals, deferDownloadForFixes)

    },
    getProject,
    applyEngineOps,
    revertRun,
    hasRun,
  }

  return (
    <Ctx.Provider value={value}>
      <PlaybackProvider duration={duration}>{children}</PlaybackProvider>
    </Ctx.Provider>
  )
}
