export const TEXT_EFFECTS = Object.freeze([
  Object.freeze({
    id: 'E002',
    name: 'Palavra por palavra',
    description: 'Revela cada palavra em sequência e destaca as marcadas com *.',
    renderer: 'word-highlight',
    duration: 4.5,
    previewText: 'Crie *textos que prendem a *atenção',
    defaultParams: Object.freeze({text: 'Crie *textos que prendem a *atenção', wordIntervalFrames: 7, wordRevealFrames: 12, fontScale: 0.095}),
  }),
  Object.freeze({
    id: 'E003',
    name: 'Legenda em blocos',
    description: 'Alterna blocos com linha de contexto e palavra-chave em destaque.',
    renderer: 'hierarchy-blocks',
    duration: 4.5,
    previewText: 'Ideias com hierarquia',
    defaultParams: Object.freeze({blocks: [
      {small: 'Cada ideia', large: 'merece destaque'},
      {small: 'Com hierarquia', large: 'sem ruído', white: true},
    ], fontScale: 0.12}),
  }),
  Object.freeze({
    id: 'E007',
    name: 'Máquina de escrever',
    description: 'Digita letra por letra, pisca o cursor e destaca trechos entre [ ].',
    renderer: 'typewriter',
    duration: 4.5,
    previewText: 'Conte uma história [memorável]',
    defaultParams: Object.freeze({text: 'Conte uma história [memorável]', framesPerCharacter: 1.7, fontScale: 0.084}),
  }),
])

export const TEXT_EFFECT_IDS = Object.freeze(TEXT_EFFECTS.map(effect => effect.id))
export const TEXT_EFFECT_BY_ID = new Map(TEXT_EFFECTS.map(effect => [effect.id, effect]))

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const boundedNumber = (value, fallback, min, max) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback

export function normalizeTextEffectParams(id, value) {
  const effect = TEXT_EFFECT_BY_ID.get(id)
  if (!effect || !isRecord(value)) return null
  const params = {...effect.defaultParams, ...value}

  if (id === 'E002') {
    if (Object.keys(value).some(key => !['text', 'wordIntervalFrames', 'wordRevealFrames', 'fontScale'].includes(key))) return null
    if (typeof params.text !== 'string' || !params.text.trim() || params.text.length > 240) return null
    return {
      text: params.text.trim(),
      wordIntervalFrames: boundedNumber(params.wordIntervalFrames, 7, 1, 48),
      wordRevealFrames: boundedNumber(params.wordRevealFrames, 12, 2, 48),
      fontScale: boundedNumber(params.fontScale, 0.095, 0.04, 0.18),
    }
  }

  if (id === 'E003') {
    if (Object.keys(value).some(key => !['blocks', 'fontScale'].includes(key))) return null
    if (!Array.isArray(params.blocks) || params.blocks.length < 1 || params.blocks.length > 6) return null
    const blocks = []
    for (const block of params.blocks) {
      if (!isRecord(block) || Object.keys(block).some(key => !['small', 'large', 'white'].includes(key))) return null
      if (typeof block.small !== 'string' || !block.small.trim() || block.small.length > 90) return null
      if (typeof block.large !== 'string' || !block.large.trim() || block.large.length > 70) return null
      if (block.white !== undefined && typeof block.white !== 'boolean') return null
      blocks.push({small: block.small.trim(), large: block.large.trim(), white: block.white === true})
    }
    return {blocks, fontScale: boundedNumber(params.fontScale, 0.12, 0.06, 0.2)}
  }

  if (id === 'E007') {
    if (Object.keys(value).some(key => !['text', 'framesPerCharacter', 'fontScale'].includes(key))) return null
    if (typeof params.text !== 'string' || !params.text.trim() || params.text.length > 240) return null
    let insideHighlight = false
    for (const character of params.text) {
      if (character === '[') {
        if (insideHighlight) return null
        insideHighlight = true
      } else if (character === ']') {
        if (!insideHighlight) return null
        insideHighlight = false
      }
    }
    if (insideHighlight) return null
    return {
      text: params.text.trim(),
      framesPerCharacter: boundedNumber(params.framesPerCharacter, 1.7, 0.25, 12),
      fontScale: boundedNumber(params.fontScale, 0.084, 0.04, 0.18),
    }
  }

  return null
}

function normalizeToken(value) {
  return String(value).normalize('NFC').toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}%]+/gu, '')
}

export function textEffectPhrases(id, params) {
  const safe = normalizeTextEffectParams(id, params)
  if (!safe) return []
  if (id === 'E002') return [safe.text.replace(/\*/g, '')]
  if (id === 'E003') return safe.blocks.flatMap(block => [block.small, block.large])
  if (id === 'E007') return [safe.text.replace(/[\[\]]/g, '')]
  return []
}

export function findTextEffectPhrase(text, words, nearTime) {
  const phrase = String(text).trim().split(/\s+/).map(normalizeToken).filter(Boolean)
  if (!phrase.length || !Array.isArray(words)) return null
  const spoken = words.map(word => ({token: normalizeToken(typeof word === 'string' ? word : word?.w), word}))
  let best = null
  for (let start = 0; start <= spoken.length - phrase.length; start++) {
    if (!phrase.every((token, index) => spoken[start + index]?.token === token)) continue
    const first = spoken[start].word
    const last = spoken[start + phrase.length - 1].word
    const match = {
      start: typeof first === 'string' ? null : first.s,
      end: typeof last === 'string' ? null : last.e,
    }
    if (nearTime == null || match.start == null) return match
    if (!best || Math.abs(match.start - nearTime) < Math.abs(best.start - nearTime)) best = match
  }
  return best
}

export function isTextEffectId(id) {
  return typeof id === 'string' && TEXT_EFFECT_BY_ID.has(id)
}
