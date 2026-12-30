import {ASPECT_SIZES, TRACK_LABELS, makeProps} from './defaults.mjs'
import {isTextEffectId, normalizeTextEffectParams} from '../editup/text-effects.mjs'

export class EngineError extends Error {
  constructor(message) {super(message);this.name = 'EngineError'}
}

const EPS = 0.001
const r3 = n => Math.round(n * 1000) / 1000
let counter = 0
export const defaultId = prefix => `${prefix}_${Date.now().toString(36).slice(-4)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

const fail = message => {throw new EngineError(message)}
const num = (value, name) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`"${name}" precisa ser um número.`)
  return value
}

export function emptyProject() {
  return {clips: [], tracks: [], markers: [], aspect: '16:9', fps: 30, media: []}
}

export function projectEnd(state) {
  return state.clips.reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0)
}

const trackOf = (state, id) => state.tracks.find(track => track.id === id)
const clipOf = (state, id) => {
  const clip = state.clips.find(item => item.id === id)
  if (!clip) fail(`Clipe "${id}" não existe. Consulte get_timeline para os IDs atuais.`)
  return clip
}
const mediaOf = (state, id) => {
  const media = state.media.find(item => item.id === id)
  if (!media) fail(`Mídia "${id}" não existe. Consulte list_media para os IDs atuais.`)
  return media
}

function group(state, ids) {
  const wanted = new Set(ids)
  const links = new Set(state.clips.filter(clip => wanted.has(clip.id) && clip.linkId).map(clip => clip.linkId))
  return state.clips.filter(clip => wanted.has(clip.id) || (clip.linkId && links.has(clip.linkId)))
}

function assertUnlocked(state, clips) {
  for (const clip of clips) {
    if (trackOf(state, clip.trackId)?.locked) fail(`A faixa de "${clip.name}" está travada.`)
  }
}

function overlapsOnTrack(clips, candidate) {
  return clips.some(other => other.id !== candidate.id && other.trackId === candidate.trackId &&
    candidate.start < other.start + other.duration - EPS && candidate.start + candidate.duration > other.start + EPS)
}

export function resolveOverlap(clips, moved, original) {
  const others = clips.filter(c => c.trackId === moved.trackId && c.id !== moved.id).sort((a, b) => a.start - b.start)
  const overlaps = s => others.some(o => s < o.start + o.duration - EPS && s + moved.duration > o.start + EPS)
  if (!overlaps(moved.start)) return moved
  const candidates = [0, ...others.map(o => o.start + o.duration), ...others.map(o => o.start - moved.duration)]
    .filter(s => s >= 0 && !overlaps(s))
    .sort((a, b) => Math.abs(a - moved.start) - Math.abs(b - moved.start))
  if (candidates.length) return {...moved, start: candidates[0]}
  return original ?? moved
}

function ensureTrack(draft, kind, id, {avoid} = {}) {
  const free = track => !avoid || !draft.clips.some(c => c.trackId === track.id && c.start < avoid.end - EPS && c.start + c.duration > avoid.start + EPS)
  const existing = draft.tracks.find(track => track.kind === kind && !track.locked && free(track) && (!id || track.id === id))
  if (existing) return existing
  if (id && trackOf(draft, id)?.kind === kind && trackOf(draft, id).locked) fail(`A faixa "${id}" está travada.`)
  return addTrack(draft, kind)
}

function addTrack(draft, kind, makeId = defaultId) {
  const [label, short] = TRACK_LABELS[kind] ?? fail(`Tipo de faixa inválido: ${kind}`)
  const n = draft.tracks.filter(track => track.kind === kind).length + 1
  const track = {id: makeId('t'), name: `${label} ${n}`, short: `${short}${n}`, kind, locked: false, hidden: false, muted: false, solo: false}
  const last = draft.tracks.map(item => item.kind).lastIndexOf(kind)
  const index = kind === 'video' ? Math.max(0, draft.tracks.findIndex(item => item.kind === 'video')) : last + 1
  draft.tracks.splice(index, 0, track)
  return track
}

function newClip(draft, env, fields) {
  return {id: env.id('c'), offset: 0, keyframes: [], ...fields, props: makeProps(fields.props)}
}

function placePicture(draft, env, media, {start, duration, offset, trackId, name}) {
  const track = ensureTrack(draft, media.kind === 'audio' ? 'audio' : 'video', trackId)
  const base = newClip(draft, env, {
    trackId: track.id, name: name ?? media.name, kind: media.kind === 'audio' ? 'audio' : 'video',
    start, duration, offset, mediaId: media.id,
  })
  return {track, base}
}

function addMediaClips(draft, env, op) {
  const media = mediaOf(draft, op.mediaId)
  const offset = op.offset ?? 0
  const available = media.kind === 'image' ? Infinity : media.duration - offset
  const duration = r3(op.duration ?? (media.kind === 'image' ? 4 : available))
  if (duration <= 0 || duration > available + EPS) fail(`Trecho inválido para "${media.name}" (duração da mídia: ${r3(media.duration)}s).`)
  const start = r3(op.start ?? projectEnd(draft))
  const {base} = placePicture(draft, env, media, {start, duration, offset, trackId: op.trackId, name: op.name})
  const kind = base.kind
  const placed = op.allowOverlap ? base : resolveOverlap(draft.clips, base)
  draft.clips.push(placed)
  const created = [placed.id]
  if (kind === 'video' && media.hasAudio && op.includeAudio !== false) {
    const linkId = env.id('link')
    placed.linkId = linkId
    const audioTrack = ensureTrack(draft, 'audio', op.audioTrackId, {avoid: {start: placed.start, end: placed.start + placed.duration}})
    const audio = newClip(draft, env, {
      trackId: audioTrack.id, name: `${media.name} · áudio`, kind: 'audio', start: placed.start, duration: placed.duration,
      offset: placed.offset, mediaId: media.id, linkId,
    })
    draft.clips.push(audio)
    created.push(audio.id)
  }
  return {created, start: placed.start, end: r3(placed.start + placed.duration)}
}

function assemble(draft, env, op) {
  if (!Array.isArray(op.segments) || !op.segments.length) fail('assemble exige "segments" com pelo menos um trecho.')
  let cursor = r3(op.start ?? 0)
  const created = []
  const startAt = cursor
  const videoTrack = ensureTrack(draft, 'video', op.trackId)
  for (const segment of op.segments) {
    const media = mediaOf(draft, segment.mediaId)
    const from = num(segment.from, 'from')
    const to = num(segment.to, 'to')
    if (to - from < 0.05) fail(`Trecho de ${r3(from)}s a ${r3(to)}s é curto demais.`)
    if (from < -EPS || to > media.duration + 0.05) fail(`Trecho ${r3(from)}–${r3(to)}s ultrapassa a mídia "${media.name}" (${r3(media.duration)}s).`)
    const duration = r3(to - from)
    const clip = newClip(draft, env, {
      trackId: videoTrack.id, name: media.name, kind: media.kind === 'audio' ? 'audio' : 'video',
      start: cursor, duration, offset: r3(Math.max(0, from)), mediaId: media.id,
    })
    if (overlapsOnTrack(draft.clips, clip)) fail(`O trecho em ${r3(cursor)}s sobrepõe um clipe existente na faixa ${videoTrack.name}. Use start após o fim da sequência atual ou outra faixa.`)
    draft.clips.push(clip)
    created.push(clip.id)
    if (media.kind === 'video' && media.hasAudio) {
      const linkId = env.id('link')
      clip.linkId = linkId
      const audioTrack = ensureTrack(draft, 'audio', op.audioTrackId, {avoid: {start: cursor, end: cursor + duration}})
      const audio = newClip(draft, env, {
        trackId: audioTrack.id, name: `${media.name} · áudio`, kind: 'audio', start: cursor, duration, offset: clip.offset,
        mediaId: media.id, linkId,
      })
      draft.clips.push(audio)
      created.push(audio.id)
    }
    cursor = r3(cursor + duration)
  }
  return {created, start: startAt, end: cursor}
}

function addText(draft, env, op) {
  if (!op.text || typeof op.text !== 'string') fail('add_text exige "text".')
  const kind = op.kind === 'subtitle' ? 'subtitle' : 'motion'
  const track = ensureTrack(draft, kind, op.trackId, {avoid: op.stack ? undefined : {start: op.start, end: op.start + op.duration}})
  const defaults = kind === 'subtitle' ? {fontSize: 54, fontWeight: 800, stroke: 3, y: 34} : {}
  const clip = newClip(draft, env, {
    trackId: track.id, name: op.name ?? op.text.slice(0, 32), kind, start: r3(num(op.start, 'start')), duration: r3(num(op.duration, 'duration')),
    text: op.text, props: {...defaults, ...(op.props ?? {})},
  })
  if (clip.duration <= 0) fail('Duração do texto precisa ser maior que zero.')
  draft.clips.push(clip)
  return {created: [clip.id]}
}

function addComposition(draft, env, op) {
  if (typeof op.code !== 'string' || !op.code.trim()) fail('add_composition exige "code".')
  const track = ensureTrack(draft, 'motion', op.trackId, {avoid: {start: op.start, end: op.start + op.duration}})
  const clip = newClip(draft, env, {
    trackId: track.id, name: op.name ?? 'Composição', kind: 'motion', start: r3(num(op.start, 'start')), duration: r3(num(op.duration, 'duration')),
    code: op.code, params: op.params ?? {}, templateId: op.templateId, props: op.props,
  })
  if (clip.duration <= 0) fail('Duração da composição precisa ser maior que zero.')
  draft.clips.push(clip)
  return {created: [clip.id]}
}

function addTextEffect(draft, env, op) {
  const allowedFields = new Set(['type', 'templateId', 'params', 'start', 'duration', 'trackId', 'name'])
  for (const key of Object.keys(op)) if (!allowedFields.has(key)) fail(`Campo "${key}" não permitido em add_text_effect.`)
  if (!isTextEffectId(op.templateId)) fail('Template de texto não está registrado no catálogo seguro.')
  const params = normalizeTextEffectParams(op.templateId, op.params ?? {})
  if (!params) fail(`Parâmetros inválidos para o template ${op.templateId}.`)
  const start = r3(num(op.start, 'start'))
  const duration = r3(num(op.duration, 'duration'))
  if (start < 0 || duration <= 0 || duration > 12) fail('O intervalo do template de texto está fora dos limites permitidos.')
  const track = ensureTrack(draft, 'motion', op.trackId, {avoid: {start, end: start + duration}})
  const clip = newClip(draft, env, {
    trackId: track.id, name: typeof op.name === 'string' ? op.name.slice(0, 80) : `${op.templateId} · Texto`,
    kind: 'motion', start, duration, templateId: op.templateId, params,
  })
  draft.clips.push(clip)
  return {created: [clip.id]}
}

function split(draft, env, op) {
  const at = r3(num(op.at, 'at'))
  const requested = op.ids?.length ? group(draft, op.ids) : draft.clips
  const wanted = new Set(requested.map(c => c.id))
  const suffixLinks = new Map()
  const out = []
  const created = []
  for (const clip of draft.clips) {
    const eligible = wanted.has(clip.id) && at > clip.start + 0.05 && at < clip.start + clip.duration - 0.05
    if (!eligible) {out.push(clip);continue}
    if (trackOf(draft, clip.trackId)?.locked) fail(`A faixa de "${clip.name}" está travada.`)
    const rel = at - clip.start
    let link
    if (clip.linkId) {
      link = suffixLinks.get(clip.linkId) ?? env.id('link')
      suffixLinks.set(clip.linkId, link)
    }
    const second = {
      ...clip, id: env.id('c'), ...(link ? {linkId: link} : {}), start: at, duration: r3(clip.duration - rel),
      offset: r3(clip.offset + rel * clip.props.speed), transitionIn: undefined,
      keyframes: clip.keyframes.filter(k => k.t >= rel).map(k => ({...k, id: env.id('kf'), t: r3(k.t - rel)})),
    }
    out.push({...clip, duration: r3(rel), keyframes: clip.keyframes.filter(k => k.t < rel)}, second)
    created.push(second.id)
  }
  if (!created.length) fail(`Nenhum clipe cruza ${at}s; nada foi dividido.`)
  draft.clips = out
  return {created}
}

function trim(draft, env, op) {
  const anchor = clipOf(draft, op.id)
  const members = group(draft, [anchor.id])
  assertUnlocked(draft, members)
  const speed = anchor.props.speed || 1
  const end = anchor.start + anchor.duration
  const from = op.from === undefined ? anchor.start : r3(num(op.from, 'from'))
  const to = op.to === undefined ? end : r3(num(op.to, 'to'))
  if (from < anchor.start - EPS || to > end + EPS) {
    // extensão permitida somente se houver mídia de origem suficiente
    const media = anchor.mediaId ? draft.media.find(m => m.id === anchor.mediaId) : null
    const newOffset = anchor.offset + (from - anchor.start) * speed
    if (!media || newOffset < -EPS || anchor.offset + (to - anchor.start) * speed > media.duration + EPS) {
      fail(`Não há mídia de origem suficiente para estender "${anchor.name}" até ${r3(from)}–${r3(to)}s.`)
    }
  }
  if (to - from < 0.05) fail('O clipe resultante ficaria curto demais.')
  const ids = new Set(members.map(m => m.id))
  draft.clips = draft.clips.map(clip => {
    if (!ids.has(clip.id)) return clip
    const shifted = (from - clip.start) * clip.props.speed
    return {
      ...clip, start: from, duration: r3(to - from), offset: r3(Math.max(0, clip.offset + shifted)),
      keyframes: clip.keyframes.map(k => ({...k, t: r3(k.t - (from - clip.start))})).filter(k => k.t >= 0 && k.t <= to - from),
    }
  })
  return {created: []}
}

function move(draft, env, op) {
  const anchor = clipOf(draft, op.id)
  const members = group(draft, [anchor.id])
  assertUnlocked(draft, members)
  const delta = r3(num(op.start, 'start') - anchor.start)
  const ids = new Set(members.map(m => m.id))
  const moved = draft.clips.map(clip => {
    if (!ids.has(clip.id)) return clip
    const trackId = clip.id === anchor.id && op.trackId ? op.trackId : clip.trackId
    if (clip.id === anchor.id && op.trackId && trackOf(draft, op.trackId)?.kind !== clip.kind && !(clip.kind === 'subtitle' || clip.kind === 'motion')) fail('A faixa de destino precisa ser do mesmo tipo.')
    return {...clip, trackId, start: r3(Math.max(0, clip.start + delta))}
  })
  const others = moved.filter(c => !ids.has(c.id))
  for (const clip of moved.filter(c => ids.has(c.id))) {
    if (overlapsOnTrack([...others, ...moved.filter(c => ids.has(c.id) && c.id !== clip.id)], clip)) fail(`Mover "${clip.name}" para ${clip.start}s sobrepõe outro clipe na mesma faixa.`)
  }
  draft.clips = moved
  return {created: []}
}

function remove(draft, env, op) {
  const targets = group(draft, op.ids ?? [])
  if (!targets.length) fail('Nenhum clipe encontrado para remover.')
  assertUnlocked(draft, targets)
  const ids = new Set(targets.map(t => t.id))
  const intervals = targets.map(t => [t.start, t.start + t.duration]).sort((a, b) => a[0] - b[0])
    .reduce((merged, [s, e]) => {
      const last = merged[merged.length - 1]
      if (last && s <= last[1] + EPS) last[1] = Math.max(last[1], e)
      else merged.push([s, e])
      return merged
    }, [])
  let remaining = draft.clips.filter(c => !ids.has(c.id))
  if (op.ripple) {
    remaining = remaining.map(clip => {
      if (trackOf(draft, clip.trackId)?.locked) return clip
      const shift = intervals.reduce((sum, [s, e]) => (e <= clip.start + EPS ? sum + (e - s) : sum), 0)
      return shift ? {...clip, start: r3(Math.max(0, clip.start - shift))} : clip
    })
  }
  draft.clips = remaining
  return {removed: [...ids]}
}

function setProps(draft, env, op) {
  const ids = new Set((op.link === false ? op.ids : group(draft, op.ids).map(c => c.id)))
  if (!ids.size) fail('set_props exige "ids".')
  for (const id of op.ids) clipOf(draft, id)
  if (!op.props || typeof op.props !== 'object') fail('set_props exige "props".')
  const known = makeProps()
  for (const key of Object.keys(op.props)) {
    if (!(key in known)) fail(`Propriedade desconhecida "${key}". Propriedades válidas: ${Object.keys(known).join(', ')}.`)
    if (typeof known[key] !== typeof op.props[key]) fail(`"${key}" espera ${typeof known[key]}.`)
  }
  const audioOnly = new Set(['volume', 'fadeIn', 'fadeOut', 'denoise', 'denoiseAmount'])
  draft.clips = draft.clips.map(clip => {
    if (!ids.has(clip.id)) return clip
    const patch = Object.fromEntries(Object.entries(op.props).filter(([key]) => op.ids.includes(clip.id) || !audioOnly.has(key) || clip.kind === 'audio'))
    return {...clip, props: {...clip.props, ...patch}}
  })
  return {created: []}
}

const clipFields = ['name', 'text', 'transitionIn', 'color', 'code', 'params']
function setClip(draft, env, op) {
  for (const id of op.ids ?? []) clipOf(draft, id)
  const ids = new Set(op.ids)
  if (!ids.size || !op.patch) fail('set_clip exige "ids" e "patch".')
  for (const key of Object.keys(op.patch)) if (!clipFields.includes(key)) fail(`Campo "${key}" não é editável por set_clip (${clipFields.join(', ')}).`)
  draft.clips = draft.clips.map(clip => ids.has(clip.id) ? {...clip, ...op.patch} : clip)
  return {created: []}
}

function addKeyframe(draft, env, op) {
  const clip = clipOf(draft, op.id)
  const t = r3(num(op.t, 't'))
  if (t < 0 || t > clip.duration + EPS) fail(`Keyframe em ${t}s fora do clipe (0–${clip.duration}s, tempo relativo).`)
  if (!(op.prop in makeProps())) fail(`Propriedade desconhecida "${op.prop}".`)
  draft.clips = draft.clips.map(item => item.id === clip.id ? {
    ...item, keyframes: [...item.keyframes.filter(k => !(k.prop === op.prop && Math.abs(k.t - t) < 0.04)), {id: env.id('kf'), prop: op.prop, t, value: num(op.value, 'value')}],
  } : item)
  return {created: []}
}

function link(draft, env, op) {
  const ids = new Set(op.ids ?? [])
  const members = draft.clips.filter(c => ids.has(c.id))
  if (members.length < 2) fail('link exige pelo menos dois clipes.')
  const id = env.id('link')
  draft.clips = draft.clips.map(c => ids.has(c.id) ? {...c, linkId: id} : c)
  return {linkId: id}
}

function unlink(draft, env, op) {
  const links = new Set(draft.clips.filter(c => (op.ids ?? []).includes(c.id) && c.linkId).map(c => c.linkId))
  draft.clips = draft.clips.map(c => {
    if (!c.linkId || !links.has(c.linkId)) return c
    const {linkId, ...rest} = c
    return rest
  })
  return {created: []}
}

function closeGaps(draft, env, op) {
  const trackIds = op.trackId ? [op.trackId] : draft.tracks.filter(t => t.kind === 'video').map(t => t.id)
  let cursor = 0
  const ids = new Set()
  const shifts = new Map()
  for (const trackId of trackIds) {
    if (trackOf(draft, trackId)?.locked) fail(`Faixa "${trackId}" travada.`)
    cursor = 0
    for (const clip of draft.clips.filter(c => c.trackId === trackId).sort((a, b) => a.start - b.start)) {
      const shift = r3(clip.start - cursor)
      if (shift > EPS) {
        shifts.set(clip.id, shift)
        if (clip.linkId) draft.clips.filter(c => c.linkId === clip.linkId).forEach(c => shifts.set(c.id, shift))
      }
      cursor = Math.max(cursor, r3(clip.start - (shifts.get(clip.id) ?? 0) + clip.duration))
      ids.add(clip.id)
    }
  }
  draft.clips = draft.clips.map(c => shifts.has(c.id) ? {...c, start: r3(c.start - shifts.get(c.id))} : c)
  return {shifted: shifts.size}
}

const handlers = {
  add_media_clip: addMediaClips,
  assemble,
  add_text: addText,
  add_composition: addComposition,
  add_text_effect: addTextEffect,
  split,
  trim,
  move,
  delete: remove,
  set_props: setProps,
  set_clip: setClip,
  add_keyframe: addKeyframe,
  link,
  unlink,
  close_gaps: closeGaps,
  add_marker(draft, env, op) {
    const marker = {id: env.id('mk'), t: r3(num(op.t, 't')), label: op.label ?? 'Marcador', kind: op.kind ?? 'marker'}
    draft.markers.push(marker)
    return {created: [marker.id]}
  },
  remove_marker(draft, env, op) {
    draft.markers = draft.markers.filter(m => m.id !== op.id)
    return {created: []}
  },
  add_track(draft, env, op) {
    const track = addTrack(draft, op.kind, env.id)
    return {created: [track.id]}
  },
  set_track(draft, env, op) {
    const track = trackOf(draft, op.id) ?? fail(`Faixa "${op.id}" não existe.`)
    const allowed = ['name', 'locked', 'hidden', 'muted', 'solo']
    for (const key of Object.keys(op.patch ?? {})) if (!allowed.includes(key)) fail(`Campo "${key}" não editável em faixa.`)
    draft.tracks = draft.tracks.map(t => t.id === track.id ? {...t, ...op.patch} : t)
    return {created: []}
  },
  set_aspect(draft, env, op) {
    if (!(op.value in ASPECT_SIZES)) fail(`Proporção inválida: ${op.value}. Use ${Object.keys(ASPECT_SIZES).join(', ')}.`)
    draft.aspect = op.value
    return {created: []}
  },
}

export const OP_TYPES = Object.keys(handlers)

export function applyOp(state, op, options = {}) {
  const handler = handlers[op?.type]
  if (!handler) fail(`Operação desconhecida "${op?.type}". Operações: ${OP_TYPES.join(', ')}.`)
  const draft = {...state, clips: state.clips.map(c => ({...c})), tracks: state.tracks.map(t => ({...t})), markers: [...state.markers]}
  const result = handler(draft, {id: options.id ?? defaultId}, op) ?? {}
  return {state: draft, result}
}

/** Aplica operações em sequência; se alguma falhar, o estado original é preservado (atômico). */
export function applyOps(state, ops, options = {}) {
  let current = state
  const results = []
  for (const [index, op] of ops.entries()) {
    try {
      const outcome = applyOp(current, op, options)
      current = outcome.state
      results.push({ok: true, type: op.type, ...outcome.result})
    } catch (error) {
      if (!(error instanceof EngineError)) throw error
      return {state, ok: false, results, error: `Operação ${index + 1} (${op?.type}): ${error.message}`, failedAt: index}
    }
  }
  return {state: current, ok: true, results}
}

/* ---------------- Consulta e análise ---------------- */

export function describeProject(state, {includeCode = false} = {}) {
  const size = ASPECT_SIZES[state.aspect] ?? ASPECT_SIZES['16:9']
  return {
    aspect: state.aspect, width: size.w, height: size.h, fps: state.fps, duration: r3(projectEnd(state)),
    tracks: state.tracks.map(track => ({
      id: track.id, name: track.name, kind: track.kind, locked: track.locked, muted: track.muted, hidden: track.hidden,
      clips: state.clips.filter(c => c.trackId === track.id).sort((a, b) => a.start - b.start).map(c => ({
        id: c.id, name: c.name, start: r3(c.start), end: r3(c.start + c.duration), duration: r3(c.duration), sourceIn: r3(c.offset),
        ...(c.mediaId ? {mediaId: c.mediaId} : {}), ...(c.linkId ? {linkId: c.linkId} : {}),
        ...(c.text ? {text: c.text} : {}), ...(c.transitionIn ? {transitionIn: c.transitionIn} : {}),
        ...(c.code ? {composition: includeCode ? c.code : `${c.code.length} caracteres de código`, params: c.params} : {}),
        ...(c.props.speed !== 1 ? {speed: c.props.speed} : {}),
      })),
    })),
    markers: state.markers.map(m => ({id: m.id, t: r3(m.t), label: m.label})),
    media: state.media.map(m => ({id: m.id, name: m.name, kind: m.kind, duration: r3(m.duration), hasAudio: m.hasAudio})),
  }
}

export function analyzeProject(state) {
  const issues = []
  const push = (severity, code, message, clipIds = []) => issues.push({severity, code, message, clipIds})
  const frame = 1 / (state.fps || 30)
  const end = projectEnd(state)
  if (!state.clips.length) push('error', 'empty', 'A timeline está vazia.')

  for (const track of state.tracks.filter(t => t.kind === 'video')) {
    const clips = state.clips.filter(c => c.trackId === track.id).sort((a, b) => a.start - b.start)
    let cursor = 0
    clips.forEach((clip, index) => {
      if (index === 0 && track.id === state.tracks.find(t => t.kind === 'video')?.id && clip.start > 0.05) {
        push('warning', 'black_start', `A faixa ${track.name} começa em ${r3(clip.start)}s: tela preta no início.`, [clip.id])
      } else if (index > 0 && clip.start - cursor > 0.05 && track.id === state.tracks.find(t => t.kind === 'video')?.id) {
        push('warning', 'gap', `Lacuna de ${r3(clip.start - cursor)}s na faixa ${track.name} em ${r3(cursor)}s (tela preta).`, [clip.id])
      }
      if (clip.start < cursor - EPS) push('error', 'overlap', `"${clip.name}" sobrepõe o clipe anterior em ${r3(cursor - clip.start)}s na faixa ${track.name}.`, [clip.id])
      cursor = Math.max(cursor, clip.start + clip.duration)
    })
  }

  for (const clip of state.clips) {
    if (clip.duration < 0.2 && clip.kind !== 'subtitle') push('warning', 'tiny_clip', `"${clip.name}" dura só ${r3(clip.duration)}s (corte abrupto/lixo de edição).`, [clip.id])
    if (clip.mediaId) {
      const media = state.media.find(m => m.id === clip.mediaId)
      if (!media) push('error', 'missing_media', `"${clip.name}" referencia uma mídia inexistente.`, [clip.id])
      else if (media.kind !== 'image' && clip.offset + clip.duration * clip.props.speed > media.duration + 0.1) {
        push('error', 'beyond_media', `"${clip.name}" usa além do fim da mídia de origem (${r3(media.duration)}s).`, [clip.id])
      }
    }
    if ((clip.kind === 'subtitle' || (clip.kind === 'motion' && !clip.code)) && !clip.text?.trim()) push('warning', 'empty_text', `"${clip.name}" não tem texto.`, [clip.id])
    if (Math.abs(clip.props.x) > 100 || Math.abs(clip.props.y) > 100) push('warning', 'off_frame', `"${clip.name}" está posicionado fora do quadro (x=${clip.props.x}, y=${clip.props.y}).`, [clip.id])
    if (clip.kind !== 'audio' && clip.props.opacity <= 0) push('warning', 'invisible', `"${clip.name}" tem opacidade 0.`, [clip.id])
    if (clip.kind === 'motion' && clip.code && clip.start + clip.duration > end + EPS) push('error', 'beyond_end', 'Composição ultrapassa o fim.', [clip.id])
  }

  const links = new Map()
  for (const clip of state.clips) if (clip.linkId) links.set(clip.linkId, [...(links.get(clip.linkId) ?? []), clip])
  for (const members of links.values()) {
    if (members.length < 2) {push('warning', 'orphan_link', `"${members[0].name}" está vinculado a um clipe que não existe.`, [members[0].id]);continue}
    const [first, ...rest] = members
    for (const other of rest) {
      const drift = Math.max(Math.abs(first.start - other.start), Math.abs(first.duration - other.duration), Math.abs(first.offset - other.offset))
      if (drift > frame * 1.5) push('error', 'av_desync', `"${first.name}" e "${other.name}" estão vinculados mas dessincronizados em ${r3(drift)}s.`, [first.id, other.id])
    }
  }
  for (const clip of state.clips.filter(c => c.kind === 'video' && c.mediaId && !c.linkId)) {
    const media = state.media.find(m => m.id === clip.mediaId)
    if (media?.hasAudio && !state.clips.some(c => c.kind === 'audio' && c.mediaId === clip.mediaId && Math.abs(c.start - clip.start) < frame * 1.5)) {
      push('info', 'unlinked_audio', `"${clip.name}" tem áudio na mídia, mas nenhum clipe de áudio acompanha — pode estar mudo (a menos que o áudio embutido esteja ativo no monitor).`, [clip.id])
    }
  }
  const subtitles = state.clips.filter(c => c.kind === 'subtitle').sort((a, b) => a.start - b.start)
  subtitles.forEach((clip, index) => {
    const next = subtitles[index + 1]
    if (next && next.start < clip.start + clip.duration - 0.05 && next.trackId === clip.trackId) push('error', 'subtitle_overlap', `Legendas "${clip.name}" e "${next.name}" se sobrepõem.`, [clip.id, next.id])
  })

  const counts = issues.reduce((acc, issue) => ({...acc, [issue.severity]: (acc[issue.severity] ?? 0) + 1}), {})
  return {ok: !issues.some(i => i.severity === 'error'), counts, issues, duration: r3(end)}
}
