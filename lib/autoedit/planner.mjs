// Planejador determinístico: transforma a análise (fala, silêncios, transcrição) em um plano AutoEdit válido.
// A IA pode refinar o plano (rota /api/autoedit/plan), mas este núcleo sempre produz uma edição real e verificável.
import {groupSentences, detectRetakes, fillerRanges, semanticCues, emphasisWords, mergeRanges, subtractRanges} from './analysis-core.mjs'
import {PLAN_VERSION, TRANSITIONS} from './schema.mjs'
import {resolveStyle} from './styles.mjs'
import {musicFor} from './sfx-library.mjs'

const r3 = n => Math.round(n * 1000) / 1000
const snapFrame = (seconds, fps = 30) => Math.round(seconds * fps) / fps
const MIN_KEEP = 0.28

export function parseNumber(raw) {
  if (raw == null) return null
  let text = String(raw).replace(/r\$|\s/gi, '')
  if (!/\d/.test(text)) return null
  if (text.includes(',') && text.includes('.')) text = text.replace(/\./g, '').replace(',', '.')
  else if (text.includes(',')) text = text.replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '')
  const value = Number(text.replace(/[^\d.]/g, ''))
  return Number.isFinite(value) ? value : null
}

/** Trechos de origem a manter: remove silêncios longos, retakes e vícios, sem cortar palavras ao meio. */
export function keepRanges(asset, config, features, fps = 30) {
  const words = asset.words ?? []
  const sentences = groupSentences(words)
  const cuts = []
  const removed = []
  const push = (start, end, reason) => {
    if (end - start > 0.02) {cuts.push({start, end}); removed.push({assetId: asset.id, from: r3(start), to: r3(end), reason})}
  }
  if (features.cuts !== false) {
    for (const silence of asset.silences ?? []) {
      if (silence.end - silence.start < config.silenceMin) continue
      push(silence.start + config.keepPause, silence.end - config.keepPause, 'silêncio')
    }
    if (config.fillers) for (const filler of fillerRanges(words)) push(filler.start - 0.02, filler.end + 0.03, `vício de fala "${filler.text}"`)
  }
  if (features.retakes !== false) {
    for (const drop of detectRetakes(sentences)) {
      const sentence = sentences[drop.sentence]
      push(sentence.start - 0.03, sentence.end + 0.05, drop.reason)
    }
  }
  const protect = (t, edge) => {
    const word = words.find(w => t > w.s + 0.015 && t < w.e - 0.015)
    if (!word) return t
    return edge === 'start' ? word.e + 0.03 : word.s - 0.03
  }
  const safeCuts = cuts.map(c => ({start: protect(c.start, 'start'), end: protect(c.end, 'end')})).filter(c => c.end > c.start)
  let kept = subtractRanges([{start: 0, end: asset.duration}], safeCuts)
  kept = mergeRanges(kept, 0.06).filter(r => r.end - r.start >= MIN_KEEP)
  if (!kept.length) kept = [{start: 0, end: asset.duration}]
  return {kept: kept.map(r => ({start: snapFrame(Math.max(0, r.start), fps), end: snapFrame(Math.min(asset.duration, r.end), fps)})).filter(r => r.end - r.start >= 1 / fps), removed, sentences}
}

/** Mapa de tempo origem → timeline para a sequência de clipes do plano. */
export function timelineMap(clips) {
  let cursor = 0
  return clips.map(clip => {
    const entry = {id: clip.id, assetId: clip.assetId, from: clip.from, to: clip.to, tStart: r3(cursor)}
    cursor += clip.to - clip.from
    return entry
  })
}

export function toTimeline(map, assetId, t, tolerance = 0.02) {
  const hit = map.find(e => e.assetId === assetId && t >= e.from - tolerance && t <= e.to + tolerance)
  return hit ? r3(hit.tStart + Math.min(Math.max(t, hit.from), hit.to) - hit.from) : null
}

const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1)

function graphicFromCue(cue) {
  const number = parseNumber(cue.value)
  const label = cue.text.length > 70 ? `${cue.text.slice(0, 67).trim()}…` : cue.text
  if (cue.type === 'percent' && number != null) return {template: 'stat-counter', duration: 3.4, sound: 'pop', params: {value: number, suffix: '%', decimals: Number.isInteger(number) ? 0 : 1, label}}
  if (cue.type === 'money' && number != null) return {template: 'stat-counter', duration: 3.4, sound: 'ding', params: {value: number, prefix: 'R$ ', decimals: Number.isInteger(number) ? 0 : 2, label}}
  if (cue.type === 'counter' && number != null) {
    const unit = cue.match.replace(/^[\d.,\s]+/, '').trim()
    return {template: 'stat-counter', duration: 3.4, sound: 'pop', params: {value: number, suffix: unit ? ` ${unit}` : '', decimals: Number.isInteger(number) ? 0 : 1, label}}
  }
  if (cue.type === 'cta') return {template: 'cta-banner', duration: 3, sound: 'ding', params: {text: capitalize(cue.match.toLowerCase())}}
  if (cue.type === 'name' && cue.value) return {template: 'lower-third', duration: 4, sound: 'swipe', params: {name: cue.value, role: ''}}
  return null
}

function planGraphics({assets, map, config, features, templateIds, totalDuration, sentencesByAsset}) {
  if (features.graphics === false) return []
  const budget = Math.max(1, Math.round((totalDuration / 60) * config.graphicsPer60))
  const priority = {name: 0, percent: 1, money: 1, counter: 2, cta: 3}
  const candidates = []
  for (const asset of assets) {
    for (const cue of semanticCues(sentencesByAsset.get(asset.id) ?? [])) {
      const graphic = graphicFromCue(cue)
      if (!graphic || !templateIds.has(graphic.template)) continue
      const at = toTimeline(map, asset.id, cue.t)
      if (at == null) continue
      candidates.push({...graphic, cue, assetId: asset.id, sourceAt: cue.t, tlAt: at, rank: priority[cue.type] ?? 5})
    }
  }
  candidates.sort((a, b) => a.tlAt - b.tlAt)
  const chosen = []
  for (const c of candidates) {
    const last = chosen.at(-1)
    if (last && c.tlAt < last.tlAt + last.duration + 1.2) {
      if (c.rank < last.rank) chosen[chosen.length - 1] = c
      continue
    }
    chosen.push(c)
  }
  const limited = chosen.length > budget ? [...chosen].sort((a, b) => a.rank - b.rank || a.tlAt - b.tlAt).slice(0, budget).sort((a, b) => a.tlAt - b.tlAt) : chosen
  return limited.map((c, i) => ({
    id: `g${i + 1}`, template: c.template, assetId: c.assetId, at: c.sourceAt, duration: Math.min(c.duration, Math.max(1.2, totalDuration - c.tlAt)),
    params: c.params, reason: `${c.cue.type} mencionado: "${c.cue.match}"`, trigger: c.cue.text, sound: c.sound,
  }))
}

/**
 * @param {{assets: any[], style?: string, features?: Record<string, boolean>, aspect?: string, overrides?: object, templates?: any[], sounds?: any[]}} input
 */
export function buildPlan({assets, style = 'dinamico', features = {}, aspect, overrides = {}, templates = [], sounds = [], fps = 30}) {
  const config = resolveStyle(style, overrides)
  const clips = []
  const removed = []
  const sentencesByAsset = new Map()
  for (const asset of assets) {
    const {kept, removed: cuts, sentences} = keepRanges(asset, config, features, fps)
    sentencesByAsset.set(asset.id, sentences)
    removed.push(...cuts)
    for (const range of kept) clips.push({id: `k${clips.length + 1}`, assetId: asset.id, from: range.start, to: range.end, role: clips.length === 0 ? 'hook' : 'body'})
  }
  if (config.maxDuration) {
    let total = 0
    const limited = []
    for (const clip of clips) {
      if (total >= config.maxDuration) break
      const length = clip.to - clip.from
      limited.push(total + length > config.maxDuration ? {...clip, to: r3(clip.from + config.maxDuration - total)} : clip)
      total += length
    }
    clips.splice(0, clips.length, ...limited)
  }
  clips.forEach((clip, i) => {
    const previous = clips[i - 1]
    if (features.reframe !== false && config.punchIn && i % (config.punchEvery + 1) === 1) {clip.zoom = config.punchScale; clip.focusX = 0.5; clip.focusY = 0.45}
    const jump = previous && (previous.assetId !== clip.assetId || clip.from - previous.to > 1.2)
    if (features.transitions !== false && config.transition !== 'cut' && jump && TRANSITIONS.includes(config.transition)) clip.transitionIn = config.transition
  })
  const transitionClips = clips.filter(c => c.transitionIn)
  if (transitionClips.length > Math.ceil(clips.length * 0.45)) transitionClips.forEach((c, i) => {if (i % 2) delete c.transitionIn})

  const map = timelineMap(clips)
  const totalDuration = map.length ? map.at(-1).tStart + (clips.at(-1).to - clips.at(-1).from) : 0
  const templateIds = new Set(templates.map(t => t.id))
  const graphicsWithSound = planGraphics({assets, map, config, features, templateIds, totalDuration, sentencesByAsset})
  const soundIds = new Set(sounds.map(s => s.id))

  const sfx = []
  if (features.sfx !== false) {
    const budget = Math.max(1, Math.round((totalDuration / 60) * config.sfxPer60))
    const events = []
    for (const clip of clips) {
      if (!clip.transitionIn) continue
      const entry = map.find(e => e.id === clip.id)
      events.push({sound: clip.transitionIn === 'whip' || clip.transitionIn === 'flash' ? 'whoosh-fast' : 'whoosh-soft', at: Math.max(0, entry.tStart - 0.06), reason: `transição ${clip.transitionIn}`, rank: 0})
    }
    for (const g of graphicsWithSound) {
      const at = toTimeline(map, g.assetId, g.at)
      if (at != null && g.sound) events.push({sound: g.sound, at, reason: `acompanha ${g.template}`, rank: 1})
    }
    events.sort((a, b) => a.at - b.at)
    const spaced = []
    for (const event of events) if (!spaced.length || event.at - spaced.at(-1).at >= 1.1) spaced.push(event)
    const picked = spaced.length > budget ? [...spaced].sort((a, b) => a.rank - b.rank || a.at - b.at).slice(0, budget).sort((a, b) => a.at - b.at) : spaced
    picked.filter(e => !soundIds.size || soundIds.has(e.sound)).forEach((e, i) => sfx.push({id: `s${i + 1}`, sound: e.sound, at: r3(e.at), atTimeline: true, volume: e.sound.startsWith('whoosh') ? 0.55 : 0.45, reason: e.reason}))
  }

  const hasWords = assets.some(a => a.words?.length)
  const first = assets.find(a => a.width && a.height)
  const chosenAspect = aspect ?? (first ? (first.height > first.width ? '9:16' : first.width === first.height ? '1:1' : '16:9') : '16:9')
  const music = features.music === true
  const plan = {
    version: PLAN_VERSION, style, aspect: chosenAspect,
    title: assets[0]?.name?.replace(/\.[^.]+$/, '') ?? 'Edição',
    summary: `${clips.length} trecho(s) mantidos, ${removed.length} corte(s), ${graphicsWithSound.length} gráfico(s), ${sfx.length} efeito(s) sonoro(s).`,
    clips,
    removed,
    captions: {
      enabled: features.captions !== false && hasWords, style: config.captionStyle, maxWords: config.captionMaxWords, position: config.captionPosition,
      emphasis: emphasisWords([...sentencesByAsset.values()].flat()),
    },
    graphics: graphicsWithSound.map(({sound, ...g}) => g),
    textEffects: [],
    sfx,
    audio: {normalize: features.audio !== false, targetLufs: config.targetLufs, denoise: false, ducking: music, fadeMs: 30, music: {enabled: music, track: musicFor(style), volumeDb: config.musicDb}},
    notes: [],
  }
  if (!hasWords) plan.notes.push('Sem transcrição: legendas, gatilhos semânticos e remoção de retakes não foram aplicados.')
  return plan
}
