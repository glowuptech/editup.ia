export const SAFE_POSITIONS = Object.freeze(['upper', 'lower', 'left', 'right', 'center'])

const REGIONS = {
  upper: {x: 0.08, y: 0.06, width: 0.84, height: 0.22},
  lower: {x: 0.08, y: 0.72, width: 0.84, height: 0.22},
  left: {x: 0.06, y: 0.34, width: 0.36, height: 0.32},
  right: {x: 0.58, y: 0.34, width: 0.36, height: 0.32},
  center: {x: 0.18, y: 0.38, width: 0.64, height: 0.24},
}

const validBox = box => box && [box.x, box.y, box.width, box.height].every(Number.isFinite)
  && box.x >= 0 && box.y >= 0 && box.width > 0 && box.height > 0
  && box.x + box.width <= 1.001 && box.y + box.height <= 1.001

function overlapRatio(region, subject, padding = 0.035) {
  const left = Math.max(region.x, subject.x - padding)
  const top = Math.max(region.y, subject.y - padding)
  const right = Math.min(region.x + region.width, subject.x + subject.width + padding)
  const bottom = Math.min(region.y + region.height, subject.y + subject.height + padding)
  if (right <= left || bottom <= top) return 0
  const subjectArea = Math.max(0.0001, (subject.width + padding * 2) * (subject.height + padding * 2))
  return Math.min(1, (right - left) * (bottom - top) / subjectArea)
}

export function chooseSafePosition(samples, at, preferred = 'lower') {
  const candidates = SAFE_POSITIONS.includes(preferred) ? [preferred, ...SAFE_POSITIONS.filter(item => item !== preferred)] : [...SAFE_POSITIONS]
  const validSamples = (Array.isArray(samples) ? samples : []).filter(sample => Number.isFinite(sample?.at)
    && Math.abs(sample.at - at) <= 2.5 && Array.isArray(sample.subjects))
  if (!validSamples.length) return {position: candidates[0], verified: false, hasEvidence: false, confidence: 0}

  const scored = candidates.map((position, order) => {
    const region = REGIONS[position]
    let weighted = 0
    let weight = 0
    let maxOverlap = 0
    for (const sample of validSamples) for (const subject of sample.subjects) {
      if (!validBox(subject.box)) continue
      const confidence = Number.isFinite(subject.confidence) ? Math.max(0.25, Math.min(1, subject.confidence)) : 0.5
      const importance = subject.kind === 'face' ? 3 : subject.kind === 'person' ? 2 : 1
      const score = overlapRatio(region, subject.box)
      weighted += score * confidence * importance
      weight += confidence * importance
      maxOverlap = Math.max(maxOverlap, score)
    }
    return {position, score: weight ? weighted / weight : 0, maxOverlap, order, detections: weight > 0}
  }).sort((a, b) => a.score - b.score || a.maxOverlap - b.maxOverlap || a.order - b.order)
  const best = scored[0]
  return {position: best.position, verified: best.detections && best.maxOverlap < 0.04, hasEvidence: best.detections, confidence: best.detections ? Math.max(0, 1 - best.maxOverlap) : 0}
}

export function samplesByAsset(takes) {
  const result = new Map()
  for (const take of takes ?? []) {
    const list = result.get(take.assetId) ?? []
    for (const sample of take.visualSamples ?? []) list.push(sample)
    result.set(take.assetId, list)
  }
  return result
}

export function applySafePositions(plan, safetyByAsset) {
  let positioned = 0
  let uncertain = 0
  let unverified = 0
  const pick = (assetId, at, preferred) => {
    const choice = chooseSafePosition(safetyByAsset.get(assetId), at, preferred)
    if (choice.verified) positioned += 1
    else if (choice.hasEvidence) uncertain += 1
    else unverified += 1
    return choice
  }
  const supportedGraphics = new Set(['stat-counter','lower-third','cta-banner','title-card'])
  const graphics = (plan.graphics ?? []).map(graphic => {
    if (!supportedGraphics.has(graphic.template)) return graphic
    const choice = pick(graphic.assetId, graphic.at, 'lower')
    return choice.hasEvidence ? {...graphic, params: {...graphic.params, safePosition: choice.position}} : graphic
  })
  const textEffects = (plan.textEffects ?? []).map(effect => {
    const choice = pick(effect.assetId, effect.at, 'lower')
    return choice.hasEvidence ? {...effect, params: {...effect.params, safePosition: choice.position}} : effect
  })
  return {plan: {...plan, graphics, textEffects}, positioned, uncertain, unverified}
}
