import {CAPTION_STYLES} from './schema.mjs'
import {findTextEffectPhrase, normalizeTextEffectParams, TEXT_EFFECT_BY_ID, textEffectPhrases} from '../editup/text-effects.mjs'

const normalized = value => String(value).normalize('NFC').toLocaleLowerCase('pt-BR')

function resolveTextEffects(plan, decisions, allowedTextEffectIds, wordsByAsset = new Map(), textEffectParams = {}, requiredTextEffectIds = []) {
  const allowed = new Set(allowedTextEffectIds)
  const clips = new Map((plan.clips ?? []).map(clip => [clip.id, clip]))
  const placements = []
  const reservedSlots = Math.min(18, new Set(requiredTextEffectIds).size)
  const candidateDecisions = [...(decisions?.textEffects ?? []).slice(0, 18 - reservedSlots)]
  const occupied = []
  const usedIds = new Set()
  for (const decision of candidateDecisions) {
    const clip = clips.get(decision?.clipId)
    if (!clip || !allowed.has(decision?.templateId) || !Number.isFinite(decision?.at) || !Number.isFinite(decision?.duration) || decision.at < clip.from || decision.at >= clip.to) continue
    const sourceWords = (wordsByAsset.get(clip.assetId) ?? []).filter(word => word.s >= clip.from - 0.02 && word.e <= clip.to + 0.02)
    const template = TEXT_EFFECT_BY_ID.get(decision.templateId)
    const params = normalizeTextEffectParams(decision.templateId, decision.params)
    const matches = template && params ? textEffectPhrases(template.id, params).map(phrase => findTextEffectPhrase(phrase, sourceWords, decision.at)) : []
    if (matches.length && matches.every(Boolean)) {
      const at = Math.min(...matches.map(match => match.start))
      const duration = Math.min(decision.duration, 12, clip.to - at)
      if (Number.isFinite(duration) && duration >= 0.2 && Math.abs(at - decision.at) <= Math.max(2, decision.duration)) {
        occupied.push({assetId: clip.assetId, start: at, end: at + duration})
        usedIds.add(decision.templateId)
      }
    }
  }
  for (const templateId of requiredTextEffectIds.filter(id => allowed.has(id) && !usedIds.has(id))) {
    const template = TEXT_EFFECT_BY_ID.get(templateId)
    if (!template) continue
    let fallback
    for (const clip of plan.clips ?? []) {
      const sourceWords = (wordsByAsset.get(clip.assetId) ?? []).filter(word => word.s >= clip.from - 0.02 && word.e <= clip.to + 0.02)
      for (let start = 0; start <= sourceWords.length - 4; start += 1) {
        const phraseWords = sourceWords.slice(start, start + 4)
        if (phraseWords.some((word, index) => index > 0 && word.s - phraseWords[index - 1].e > 0.9)) continue
        const at = phraseWords[0].s
        const end = phraseWords.at(-1).e
        if (end > clip.to + 0.02 || occupied.some(range => range.assetId === clip.assetId && at < range.end && end > range.start)) continue
        const words = phraseWords.map(word => word.w)
        const params = templateId === 'E003'
          ? {blocks: [{small: words.slice(0, 2).join(' '), large: words.slice(2).join(' ')}]}
          : {text: templateId === 'E002' ? `${words.slice(0, -1).join(' ')} *${words.at(-1)}` : `${words.slice(0, -1).join(' ')} [${words.at(-1)}]`}
        fallback = {templateId, clipId: clip.id, at, duration: Math.min(template.duration, Math.max(0.8, end - at + 0.8), clip.to - at, 12), params, reason: 'Aplicado porque foi selecionado explicitamente.'}
        occupied.push({assetId: clip.assetId, start: at, end})
        break
      }
      if (fallback) break
    }
    if (fallback) candidateDecisions.push(fallback)
  }
  for (const decision of candidateDecisions.slice(0, 18)) {
    const template = TEXT_EFFECT_BY_ID.get(decision?.templateId)
    const clip = clips.get(decision?.clipId)
    if (!template || !allowed.has(template.id) || !clip) continue
    if (!Number.isFinite(decision.at) || decision.at < clip.from || decision.at >= clip.to) continue
    const generatedParams = normalizeTextEffectParams(template.id, decision.params)
    if (!generatedParams) continue
    const selected = textEffectParams[template.id] ?? {}
    const params = normalizeTextEffectParams(template.id, {...generatedParams, ...Object.fromEntries(['fontFamily', 'fontWeight', 'fontScale', 'textColor', 'highlightColor', 'backgroundColor', 'backgroundOpacity', 'gradientStart', 'gradientEnd', 'colorMode', 'lineWidth', 'lineMode', 'cursorColor'].filter(key => key in selected).map(key => [key, selected[key]]))})
    if (!params) continue
    const sourceWords = (wordsByAsset.get(clip.assetId) ?? []).filter(word => word.s >= clip.from - 0.02 && word.e <= clip.to + 0.02)
    const matches = textEffectPhrases(template.id, params).map(phrase => findTextEffectPhrase(phrase, sourceWords, decision.at))
    if (!matches.length || matches.some(match => !match)) continue
    const at = Math.min(...matches.map(match => match.start))
    if (Math.abs(at - decision.at) > Math.max(2, decision.duration ?? 0)) continue
    const duration = Math.min(Number(decision.duration), 12, clip.to - at)
    if (!Number.isFinite(duration) || duration < 0.2) continue
    placements.push({
      id: `te${placements.length + 1}`,
      clipId: clip.id,
      templateId: template.id,
      assetId: clip.assetId,
      at: Math.round(at * 1000) / 1000,
      duration: Math.round(duration * 1000) / 1000,
      params,
      reason: typeof decision.reason === 'string' ? decision.reason.trim().slice(0, 220) : '',
    })
  }
  return placements
}

export function applyCreativeDecisions(plan, decisions, spokenWords, {allowReframe = true, allowedTextEffectIds = [], requiredTextEffectIds = [], wordsByAsset, textEffectParams = {}} = {}) {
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
  const textEffects = resolveTextEffects(plan, decisions, allowedTextEffectIds, wordsByAsset, textEffectParams, requiredTextEffectIds)
  const summary = plan.summary?.replace(/\d+ gráfico\(s\)/, `${graphics.length} gráfico(s)`)
  const notes = [...(plan.notes ?? [])]
  if (requiredTextEffectIds.length) {
    const appliedIds = new Set(textEffects.map(effect => effect.templateId))
    const applied = requiredTextEffectIds.filter(id => appliedIds.has(id))
    const missing = requiredTextEffectIds.filter(id => !appliedIds.has(id))
    if (applied.length) notes.push(`Animações selecionadas inseridas na timeline: ${applied.join(', ')}.`)
    if (missing.length) notes.push(`Não foi possível inserir ${missing.join(', ')}: não há uma frase falada contínua adequada dentro dos trechos mantidos.`)
  } else if (allowedTextEffectIds.length) {
    notes.push(textEffects.length
      ? `Direção de texto da IA: posicionou ${textEffects.length} template(s) com base em frases transcritas.`
      : 'A IA não encontrou um trecho falado adequado para os templates de texto selecionados.')
  }
  if (clipDecisions.size && allowReframe) {
    const zooms = clips.filter(clip => clip.zoom).length
    notes.push(`Direção visual da IA: analisou ${clipDecisions.size} quadro(s) e selecionou ${zooms} reenquadramento(s) com base no conteúdo.`)
  }
  if (rationale) notes.push(`Direção criativa da IA: ${rationale}`)
  return {
    ...plan,
    ...(summary ? {summary: textEffects.length ? `${summary} ${textEffects.length} efeito(s) de texto.` : summary} : {}),
    clips,
    textEffects,
    captions: {...plan.captions, style: captionStyle, emphasis: emphasis.length ? emphasis : plan.captions.emphasis},
    graphics,
    notes: notes.length ? notes.slice(0, 40) : plan.notes,
  }
}
