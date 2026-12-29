import {CAPTION_STYLES} from './schema.mjs'

const normalized = value => String(value).normalize('NFC').toLocaleLowerCase('pt-BR')

export function applyCreativeDecisions(plan, decisions, spokenWords) {
  const allowed = new Set(spokenWords.map(normalized))
  const byId = new Map((decisions?.graphics ?? []).map(item => [item.id, item]))
  const graphics = plan.graphics
    .filter(graphic => byId.get(graphic.id)?.use === true)
    .map(graphic => {
      const reason = byId.get(graphic.id)?.reason
      return reason ? {...graphic, reason: reason.trim().slice(0, 220)} : graphic
    })
  const emphasis = [...new Set((decisions?.emphasis ?? []).filter(word => allowed.has(normalized(word))))].slice(0, 30)
  const captionStyle = CAPTION_STYLES.includes(decisions?.captionStyle) ? decisions.captionStyle : plan.captions.style
  const rationale = typeof decisions?.rationale === 'string' ? decisions.rationale.trim().slice(0, 240) : ''
  const summary = plan.summary?.replace(/\d+ gráfico\(s\)/, `${graphics.length} gráfico(s)`)
  return {
    ...plan,
    ...(summary ? {summary} : {}),
    captions: {...plan.captions, style: captionStyle, emphasis: emphasis.length ? emphasis : plan.captions.emphasis},
    graphics,
    notes: rationale ? [...(plan.notes ?? []), `Direção criativa da IA: ${rationale}`].slice(0, 40) : plan.notes,
  }
}
