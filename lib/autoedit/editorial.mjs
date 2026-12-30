import {groupSentences} from './analysis-core.mjs'

// Cobre inclusive intervalos sem fala. Os limites entre duas frases ficam na pausa.
export function takeInventory(assets, fps) {
  const takes = []
  for (const asset of assets) {
    const words = (asset.words ?? []).filter(w => Number.isFinite(w.s) && Number.isFinite(w.e) &&
      w.s >= 0 && w.s < asset.duration && w.e > w.s)
    const sentences = groupSentences(words)
    let cursor = 0
    const add = (end, text = '') => {
      const to = Math.min(asset.duration, Math.round(end * fps) / fps)
      if (to - cursor < 0.1) return
      takes.push({id: 't' + takes.length, assetId: asset.id, name: asset.name, kind:asset.kind, from: cursor, to, text})
      cursor = to
    }
    const silent = boundary => {
      const end = Math.min(asset.duration, boundary)
      while (end - cursor > 8.2) add(cursor + 8)
      add(end)
    }
    for (const [i, sentence] of sentences.entries()) {
      if (sentence.start - cursor > 1) silent(sentence.start - 0.15)
      const gap = (sentences[i + 1]?.start ?? asset.duration) - sentence.end
      add(sentence.end + Math.min(0.2, Math.max(0, gap / 2)), sentence.text)
    }
    silent(asset.duration)
  }
  return takes
}

export function resolveSequence(takes, choices, allowOmissions) {
  const byId = new Map(takes.map(t => [t.id, t]))
  if (!Array.isArray(choices) || !choices.length || (!allowOmissions && choices.length !== takes.length))
    throw Error('A IA devolveu uma seleção incompleta.')
  const sequence = choices.map(choice => {
    const take = byId.get(choice.id)
    if (!take) throw Error('A IA indicou um take desconhecido ou repetido.')
    byId.delete(choice.id)
    return {...take, reason: choice.reason, role: choice.role, preservePause: choice.preservePause,
      transition: choice.transition, exposure: choice.exposure, temperature: choice.temperature, coverOn: choice.coverOn}
  })
  const hosts = new Set()
  for (const take of sequence.filter(t => t.coverOn != null)) {
    const host = sequence.find(t => t.id === take.coverOn)
    if (take.kind !== 'video' || take.role !== 'broll' || take.text || !host?.text || host.coverOn || hosts.has(host.id))
      throw Error('Cobertura incompatível com os takes selecionados.')
    hosts.add(host.id)
  }
  return sequence
}
