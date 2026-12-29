import {CAPTION_STYLES} from './schema.mjs'

const normalized = value => String(value).normalize('NFC').toLocaleLowerCase('pt-BR')

export function applyCreativeDecisions(plan, decisions, spokenWords, {allowReframe = true} = {}) {
  const allowed = new Set(spokenWords.map(normalized))
  const byId = new Map((decisions?.graphics ?? []).map(item => [item.id, item]))
  const graphics = plan.graphics
    .filter(graphic => byId.get(graphic.id)?.use === true)
    .map(graphic => {
      const reason = byId.get(graphic.id)?.reason
      return reason ? {...graphic, reason: reason.trim().slice(0, 220)} : graphic
    })
  const plannedClipIds = new Set((plan.clips ?? []).map(clip => clip.id))
  const clipDecisions = new Map((decisions?.visualDecisions ?? []).filter(item => plannedClipIds.has(item.clipId)).map(item => [item.clipId, item]))
  const clips = Array.isArray(plan.clips) ? plan.clips.map(clip => {
    const decision = clipDecisions.get(clip.id)
    if (!decision || !allowReframe) return clip
    if (decision.useZoom) return {...clip, zoom: clip.zoom ?? 1.06}
    const {zoom, focusX, focusY, ...unchanged} = clip
    return unchanged
  }) : undefined
  const emphasis = [...new Set((decisions?.emphasis ?? []).filter(word => allowed.has(normalized(word))))].slice(0, 30)
  const captionStyle = CAPTION_STYLES.includes(decisions?.captionStyle) ? decisions.captionStyle : plan.captions.style
  const rationale = typeof decisions?.rationale === 'string' ? decisions.rationale.trim().slice(0, 240) : ''
  const summary = plan.summary?.replace(/\d+ gráfico\(s\)/, `${graphics.length} gráfico(s)`)
  const notes = [...(plan.notes ?? [])]
  if (clipDecisions.size && allowReframe) {
    const zooms = clips.filter(clip => clip.zoom).length
    notes.push(`Direção visual da IA: analisou ${clipDecisions.size} quadro(s) e selecionou ${zooms} reenquadramento(s) com base no conteúdo.`)
  }
  if (rationale) notes.push(`Direção criativa da IA: ${rationale}`)
  return {
    ...plan,
    ...(summary ? {summary} : {}),
    clips,
    captions: {...plan.captions, style: captionStyle, emphasis: emphasis.length ? emphasis : plan.captions.emphasis},
    graphics,
    notes: notes.length ? notes.slice(0, 40) : plan.notes,
  }
}
