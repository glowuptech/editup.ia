// Converte um plano AutoEdit em operações do motor da timeline. Tudo passa pelo motor: nada escreve direto no projeto.
import {timelineMap, toTimeline} from './planner.mjs'
import {chooseSafePosition} from './visual-safety.mjs'

const r3 = n => Math.round(n * 1000) / 1000
const db = linear => Math.round(20 * Math.log10(Math.max(0.01, linear)) * 10) / 10

export function assemblyOps(plan) {
  return [{type: 'assemble', start: 0, segments: plan.clips.map(c => ({mediaId: c.assetId, from: c.from, to: c.to}))}]
}

/** Associa os IDs criados por `assemble` aos clipes do plano (vídeo e, se houver, o áudio ligado). */
export function mapCreated(plan, project, created) {
  const queue = [...created]
  return plan.clips.map(clip => {
    const media = project.media.find(m => m.id === clip.assetId)
    const video = queue.shift()
    const audio = media?.kind === 'video' && media.hasAudio ? queue.shift() : undefined
    return {planId: clip.id, picture: video, audio, isAudioOnly: media?.kind === 'audio'}
  })
}

const captionToken = value => String(value).normalize('NFC').toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}%]+/gu, '')

function captionWordsCoveredByMotions(plan, words, map) {
  const suppressed = new Set()
  const overlays = [
    ...(plan.graphics ?? []).map(item => ({assetId: item.assetId, at: item.at, duration: item.duration, text: item.params?.text ?? item.params?.label ?? item.params?.name ?? item.trigger ?? ''})),
    ...(plan.textEffects ?? []).map(item => ({assetId: item.assetId, at: item.at, duration: item.duration, text: typeof item.params?.text === 'string' ? item.params.text : (item.params?.blocks ?? []).map(block => `${block.small} ${block.large}`).join(' ')})),
  ]
  for (const overlay of overlays) {
    const entry = map.find(item => item.assetId === overlay.assetId && overlay.at >= item.from - 0.02 && overlay.at < item.to)
    if (!entry) continue
    const phrase = String(overlay.text).replace(/[*\[\]]/g, '').split(/\s+/).map(captionToken).filter(Boolean)
    const source = (words.get(overlay.assetId) ?? []).filter(word => word.s >= entry.from - 0.02 && word.e <= entry.to + 0.02)
    if (!phrase.length || !source.length) continue
    let match = null
    for (let index = 0; index <= source.length - phrase.length; index += 1) {
      if (!phrase.every((token, offset) => captionToken(source[index + offset].w) === token)) continue
      const candidate = {start: source[index].s, end: source[index + phrase.length - 1].e}
      if (!match || Math.abs(candidate.start - overlay.at) < Math.abs(match.start - overlay.at)) match = candidate
    }
    if (!match) continue
    const overlayStart = toTimeline(map, overlay.assetId, overlay.at)
    const overlayEnd = overlayStart == null ? null : overlayStart + Math.min(overlay.duration, entry.to - overlay.at)
    if (overlayStart == null || overlayEnd == null) continue
    for (const word of source) {
      if (word.s < match.start || word.e > match.end) continue
      const wordStart = toTimeline(map, overlay.assetId, word.s)
      const wordEnd = toTimeline(map, overlay.assetId, word.e)
      if (wordStart != null && wordEnd != null && wordStart < overlayEnd && wordEnd > overlayStart) {
        suppressed.add(`${overlay.assetId}:${word.s}:${word.e}:${captionToken(word.w)}`)
      }
    }
  }
  return suppressed
}

export function captionChunks(plan, words, map) {
  if (!plan.captions?.enabled) return []
  const suppressed = captionWordsCoveredByMotions(plan, words, map)
  const chunks = []
  for (const entry of map) {
    const source = (words.get(entry.assetId) ?? []).filter(w => w.s >= entry.from - 0.02 && w.e <= entry.to + 0.02)
    let current = []
    const flush = () => {if (current.length) chunks.push(current); current = []}
    for (const word of source) {
      if (suppressed.has(`${entry.assetId}:${word.s}:${word.e}:${captionToken(word.w)}`)) {flush(); continue}
      const previous = current.at(-1)
      if (previous && (word.s - previous.e > 0.45 || current.length >= plan.captions.maxWords)) flush()
      current.push({w: word.w, s: r3(entry.tStart + Math.max(0, word.s - entry.from)), e: r3(entry.tStart + Math.max(0.02, word.e - entry.from)), sourceAt:word.s, assetId:entry.assetId})
      if (/[.!?]$/.test(word.w)) flush()
    }
    flush()
  }
  return chunks
}

export function overlayOps(plan, {mapping, words, templates, captionAccent, visualSafety = new Map()}) {
  const ops = []
  const skipped = []
  const map = timelineMap(plan.clips)
  const endOfVideo = map.length ? map.at(-1).tStart + map.at(-1).to - map.at(-1).from : 0
  const byTransition = new Map()
  const zooms = new Map()
  const audioIds = []
  for (const item of mapping) {
    const clip = plan.clips.find(c => c.id === item.planId)
    if (clip.transitionIn && item.picture && !item.isAudioOnly) byTransition.set(clip.transitionIn, [...(byTransition.get(clip.transitionIn) ?? []), item.picture])
    if (clip.zoom && clip.zoom !== 1 && item.picture && !item.isAudioOnly) zooms.set(clip.zoom, [...(zooms.get(clip.zoom) ?? []), item.picture])
    if ((clip.exposure || clip.temperature) && item.picture && !item.isAudioOnly) ops.push({type:'set_props', ids:[item.picture], link:false, props:{exposure:clip.exposure ?? 0, temperature:clip.temperature ?? 0}})
    if (item.isAudioOnly) audioIds.push(item.picture)
    if (item.audio) audioIds.push(item.audio)
  }
  for (const [transition, ids] of byTransition) ops.push({type: 'set_clip', ids, patch: {transitionIn: transition}})
  for (const [zoom, ids] of zooms) ops.push({type: 'set_props', ids, link: false, props: {scale: Math.round(zoom * 100)}})
  if (audioIds.length && plan.audio?.normalize !== false) {
    const fade = Math.min(0.06, Math.max(0.01, (plan.audio?.fadeMs ?? 30) / 1000))
    ops.push({type: 'set_props', ids: audioIds, link: false, props: {fadeIn: fade, fadeOut: fade}})
  }

  const caption = templates.caption
  if (plan.captions?.enabled && caption?.code) {
    const chunks = captionChunks(plan, words, map)
    chunks.forEach((chunk, i) => {
      const start = Math.max(0, chunk[0].s - 0.03)
      const next = chunks[i + 1]?.[0].s
      const end = Math.min(endOfVideo, chunk.at(-1).e + 0.18, next != null ? next - 0.01 : Infinity)
      if (end - start < 0.1) return
      ops.push({
        type: 'add_composition', name: chunk.map(w => w.w).join(' ').slice(0, 28), templateId: 'caption', code: caption.code, start: r3(start), duration: r3(end - start),
        params: {words: chunk.map(w => ({w: w.w, s: r3(w.s - start), e: r3(w.e - start)})), style: plan.captions.style, position: chooseSafePosition(visualSafety.get(chunk[0].assetId), chunk[0].sourceAt, plan.captions.position ?? 'lower').position, emphasis: plan.captions.emphasis ?? [], ...(captionAccent ? {accent: captionAccent} : {})},
      })
    })
    if (!chunks.length) skipped.push('Legendas: nenhuma palavra transcrita dentro dos trechos mantidos.')
  }
  for (const graphic of plan.graphics ?? []) {
    const template = templates[graphic.template]
    const at = toTimeline(map, graphic.assetId, graphic.at)
    if (!template?.code) {skipped.push(`Gráfico ${graphic.id}: modelo "${graphic.template}" indisponível.`); continue}
    if (at == null) {skipped.push(`Gráfico ${graphic.id}: o momento citado foi cortado da edição.`); continue}
    if (endOfVideo - at < 0.1) continue
    ops.push({type: 'add_composition', name: `${graphic.template}: ${String(graphic.params?.label ?? graphic.params?.name ?? graphic.params?.text ?? graphic.id).slice(0, 28)}`, templateId: graphic.template, code: template.code, start: at, duration: Math.min(graphic.duration, endOfVideo - at), params: graphic.params ?? {}})
  }
  for (const effect of plan.textEffects ?? []) {
    const sourceClip = plan.clips.find(clip => clip.id === effect.clipId && clip.assetId === effect.assetId)
    const at = toTimeline(map, effect.assetId, effect.at)
    if (!sourceClip || at == null) {skipped.push(`Efeito ${effect.templateId}: o momento escolhido pela IA não está na montagem.`); continue}
    const duration = Math.min(effect.duration, sourceClip.to - effect.at, 12)
    if (!Number.isFinite(duration) || duration < 0.2) {skipped.push(`Efeito ${effect.templateId}: trecho curto demais para aplicar.`); continue}
    const label = typeof effect.params?.text === 'string' ? effect.params.text : Array.isArray(effect.params?.blocks) ? effect.params.blocks.map(block => block.large).join(' · ') : effect.templateId
    ops.push({type: 'add_text_effect', name: `${effect.templateId} · ${String(label).slice(0, 48)}`, templateId: effect.templateId, start: at, duration, params: effect.params})
  }
  return {ops, skipped}
}

/** Efeitos sonoros e trilha ficam em faixas de áudio próprias, para nunca deslocar a fala. */
export function soundOps(plan, {project, sfxMedia = {}, musicMedia, sfxTrackId, musicTrackId, totalDuration}) {
  const sfxOps = []
  const skipped = []
  for (const effect of plan.sfx ?? []) {
    const mediaId = sfxMedia[effect.sound]
    const media = project.media.find(m => m.id === mediaId)
    if (!media) {skipped.push(`Efeito "${effect.sound}" indisponível.`); continue}
    if (totalDuration - effect.at < 0.05) continue
    sfxOps.push({type: 'add_media_clip', mediaId, start: effect.at, duration: r3(Math.min(media.duration, 2.5, totalDuration - effect.at)), trackId: sfxTrackId, name: `SFX · ${effect.sound}`})
  }
  const musicOps = []
  const musicMediaEntry = project.media.find(m => m.id === musicMedia)
  if (plan.audio?.music?.enabled && musicMediaEntry && musicTrackId) {
    let cursor = 0
    while (cursor < totalDuration - 0.05) {
      const length = r3(Math.min(musicMediaEntry.duration, totalDuration - cursor))
      musicOps.push({type: 'add_media_clip', mediaId: musicMedia, start: r3(cursor), duration: length, trackId: musicTrackId, name: `Trilha · ${plan.audio.music.track}`})
      cursor += length
    }
  } else if (plan.audio?.music?.enabled) skipped.push('Trilha indisponível.')
  return {sfxOps, musicOps, skipped}
}

/**
 * Executa o plano em lotes atômicos sob o mesmo runId (um único "desfazer" reverte tudo).
 * @param {{plan: any, ed: {getProject: () => any, applyEngineOps: (ops: any[], meta: any) => any}, runId: string, words: Map<string, any[]>, templates: Record<string, {code: string}>, sfxMedia?: Record<string, string>, musicMedia?: string, captionAccent?: string}} input
 */
export function applyPlan({plan, ed, runId, words, templates, sfxMedia = {}, musicMedia, captionAccent, visualSafety = new Map(), onStage = () => {}}) {
  const meta = {runId}
  const skipped = []
  onStage('montagem', 'running', `${plan.clips.length} trecho(s)`)
  const assembled = ed.applyEngineOps(assemblyOps(plan), meta)
  if (!assembled.ok) return {ok: false, error: assembled.error, skipped}
  onStage('montagem', 'done', `${Math.round(assembled.results[0].end * 10) / 10}s na timeline`)
  onStage('motion', 'running')
  const created = assembled.results[0].created
  const totalDuration = assembled.results[0].end
  const mapping = mapCreated(plan, ed.getProject(), created)

  const overlay = overlayOps(plan, {mapping, words, templates, captionAccent, visualSafety})
  skipped.push(...overlay.skipped)
  const needSfx = (plan.sfx ?? []).some(s => sfxMedia[s.sound])
  const needMusic = plan.audio?.music?.enabled && musicMedia
  const trackOps = [...(needSfx ? [{type: 'add_track', kind: 'audio'}] : []), ...(needMusic ? [{type: 'add_track', kind: 'audio'}] : [])]
  const first = ed.applyEngineOps([...overlay.ops, ...trackOps], meta)
  if (!first.ok) return {ok: false, error: first.error, skipped, partial: true}
  const trackIds = first.results.slice(overlay.ops.length).map(r => r.created?.[0])
  const sfxTrackId = needSfx ? trackIds.shift() : undefined
  const musicTrackId = needMusic ? trackIds.shift() : undefined

  const sound = soundOps(plan, {project: ed.getProject(), sfxMedia, musicMedia, sfxTrackId, musicTrackId, totalDuration})
  skipped.push(...sound.skipped)
  let sfxCount = 0
  if (sound.sfxOps.length || sound.musicOps.length) {
    const second = ed.applyEngineOps([...sound.sfxOps, ...sound.musicOps], meta)
    if (!second.ok) return {ok: false, error: second.error, skipped, partial: true}
    sfxCount = sound.sfxOps.length
    const gains = []
    second.results.forEach((result, i) => {
      const id = result.created?.[0]
      if (!id) return
      if (i < sound.sfxOps.length) gains.push({type: 'set_props', ids: [id], link: false, props: {volume: db(plan.sfx[i]?.volume ?? 0.5)}})
      else gains.push({type: 'set_props', ids: [id], link: false, props: {volume: plan.audio.music.volumeDb, fadeIn: 1, fadeOut: i === second.results.length - 1 ? 1.5 : 0}})
    })
    if (gains.length) {
      const third = ed.applyEngineOps(gains, meta)
      if (!third.ok) return {ok: false, error: third.error, skipped, partial: true}
    }
  }
  let coverTrack
  if (plan.covers?.length) {
    const added = ed.applyEngineOps([{type:'add_track', kind:'video'}], meta)
    if (!added.ok) return {ok:false, error:added.error, skipped}
    coverTrack = added.results[0].created[0]
    const covered = ed.applyEngineOps([{type:'set_track', id:coverTrack, patch:{muted:true, name:'Cobertura'}},
      ...plan.covers.map(c => ({type:'add_media_clip', trackId:coverTrack, includeAudio:false, mediaId:c.assetId,
        offset:c.from, start:c.start, duration:c.duration}))], meta)
    if (!covered.ok) return {ok:false, error:covered.error, skipped}
  }
  return {ok: true, coverTrack, duration: totalDuration, clips: plan.clips.length, captions: overlay.ops.filter(o => o.templateId === 'caption').length, graphics: overlay.ops.filter(o => o.type === 'add_composition').length, textEffects: overlay.ops.filter(o => o.type === 'add_text_effect').length, sfx: sfxCount, skipped}
}
