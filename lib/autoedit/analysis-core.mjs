// Funções puras de análise (navegador, Next e worker). Tempos em segundos do arquivo de origem.

const FILLERS = new Set(['uh', 'um', 'uhm', 'hmm', 'hum', 'ahn', 'ahm', 'eh', 'éh', 'ãh', 'ah', 'éé', 'ééé', 'er', 'erm', 'tipo'])
const STRICT_FILLERS = new Set(['uh', 'um', 'uhm', 'hmm', 'hum', 'ahn', 'ahm', 'éh', 'ãh', 'éé', 'ééé', 'er', 'erm', 'eh'])

export const normalizeWord = word => String(word).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9%$]/g, '')

export function speechFromSilences(duration, silences, minSpeech = 0.12) {
  const out = []
  let cursor = 0
  for (const silence of [...silences].sort((a, b) => a.start - b.start)) {
    if (silence.start - cursor >= minSpeech) out.push({start: cursor, end: silence.start})
    cursor = Math.max(cursor, silence.end)
  }
  if (duration - cursor >= minSpeech) out.push({start: cursor, end: duration})
  return out
}

/** Agrupa palavras em frases: quebra em pausas longas, pontuação final ou tamanho máximo. */
export function groupSentences(words, {gap = 0.55, maxWords = 28} = {}) {
  const sentences = []
  let current = []
  const flush = () => {
    if (!current.length) return
    sentences.push({index: sentences.length, start: current[0].s, end: current.at(-1).e, text: current.map(w => w.w).join(' ').replace(/\s+([,.!?;:])/g, '$1'), words: current})
    current = []
  }
  words.forEach((word, i) => {
    current.push(word)
    const next = words[i + 1]
    const ends = /[.!?…]$/.test(word.w)
    if (!next || next.s - word.e > gap || (ends && next.s - word.e > 0.18) || current.length >= maxWords) flush()
  })
  flush()
  return sentences
}

const tokens = text => text.split(/\s+/).map(normalizeWord).filter(Boolean)

export function similarity(a, b) {
  const ta = tokens(a), tb = tokens(b)
  if (!ta.length || !tb.length) return 0
  const setB = new Set(tb)
  const shared = ta.filter(t => setB.has(t)).length
  const jaccard = shared / new Set([...ta, ...tb]).size
  let prefix = 0
  while (prefix < Math.min(ta.length, tb.length) && ta[prefix] === tb[prefix]) prefix++
  return Math.max(jaccard, prefix / Math.min(ta.length, tb.length))
}

/**
 * Repetições/retakes: se uma frase é muito parecida com uma posterior próxima, a anterior é uma tentativa descartada.
 * Também marca frases truncadas (começo falso seguido de recomeço).
 */
export function detectRetakes(sentences, {window = 45, threshold = 0.62} = {}) {
  const dropped = new Map()
  for (let i = 0; i < sentences.length; i++) {
    const a = sentences[i]
    if (tokens(a.text).length < 2) continue
    for (let j = i + 1; j < sentences.length && sentences[j].start - a.end <= window; j++) {
      const b = sentences[j]
      const score = similarity(a.text, b.text)
      const truncated = tokens(a.text).length < tokens(b.text).length * 0.7 && score >= 0.5
      if (score >= threshold || truncated) {
        dropped.set(i, {sentence: a.index, keptSentence: b.index, similarity: +score.toFixed(2), reason: truncated ? 'início falso seguido de recomeço' : 'frase repetida; mantida a última tentativa'})
        break
      }
    }
  }
  return [...dropped.values()]
}

/** Intervalos de disfluência (hum, uh...) com folga de alinhamento. */
export function fillerRanges(words, {strict = true} = {}) {
  const set = strict ? STRICT_FILLERS : FILLERS
  return words.filter((word, i) => {
    const token = normalizeWord(word.w)
    // "um" pode ser artigo ou numeral. Só remover quando isolado por pausas.
    if (token === 'um' && ((words[i+1]?.s ?? Infinity) - word.e < 0.45 || word.s - (words[i-1]?.e ?? -Infinity) < 0.45)) return false
    return set.has(token) && word.e - word.s <= 1.2
  }).map(word => ({start: word.s, end: word.e, text: word.w}))
}

const KEY_PATTERNS = [
  {type: 'percent', re: /(\d+(?:[.,]\d+)?)\s?(%|por\s?cento)/i},
  {type: 'money', re: /(r\$\s?\d[\d.,]*|\d[\d.,]*\s?(?:reais|real|dólares|dolares|euros|mil reais))/i},
  {type: 'counter', re: /(\d[\d.,]*)\s?(mil|milhões|milhoes|milhão|bilhões|bilhoes|k|vezes|x|anos|dias|pessoas|clientes|usuários|usuarios|seguidores|alunos)/i},
  {type: 'cta', re: /(inscreva|se inscreva|assine|link na bio|link na descrição|clique|compre|garanta|siga|comente|salve|baixe|acesse|cadastre)/i},
  {type: 'comparison', re: /(versus|\bvs\b|comparado|em comparação|antes e depois|melhor que|pior que|diferença entre)/i},
  {type: 'list', re: /(primeiro(?:\b|,)|em primeiro lugar|segundo(?:\b|,)|terceiro(?:\b|,)|passo\s?\d|dica\s?\d|número\s?\d|benefício)/i},
  {type: 'name', re: /(?:meu nome é|me chamo|eu sou (?:o|a)?\s?)\s*([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\p{L}]+(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\p{L}]+)?)/u},
]

/** Gatilhos semânticos determinísticos: a IA os recebe como candidatos e decide quais usar. */
export function semanticCues(sentences) {
  const cues = []
  for (const sentence of sentences) {
    for (const {type, re} of KEY_PATTERNS) {
      const match = sentence.text.match(re)
      if (!match) continue
      const first = normalizeWord(match[0].split(/\s+/)[0])
      const hit = sentence.words.find(w => normalizeWord(w.w).includes(first.slice(0, 4))) ?? sentence.words[0]
      cues.push({type, t: +hit.s.toFixed(3), tEnd: +sentence.end.toFixed(3), sentence: sentence.index, text: sentence.text.slice(0, 160), match: match[0].trim(), value: match[1]?.trim() ?? null})
    }
  }
  return cues
}

/** Palavras que merecem destaque nas legendas: números, termos em caixa alta e palavras longas/raras. */
export function emphasisWords(sentences, limit = 40) {
  const counts = new Map()
  for (const sentence of sentences) for (const word of sentence.words) {
    const key = normalizeWord(word.w)
    if (key.length > 5) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const score = word => {
    const key = normalizeWord(word.w)
    if (!key) return 0
    let value = 0
    if (/\d/.test(key)) value += 3
    if (/[A-ZÁÉÍÓÚ]{3,}/.test(word.w)) value += 2
    if (key.length >= 8) value += 1
    if (counts.get(key) > 1) value += 0.5
    return value
  }
  return sentences.flatMap(s => s.words).map(w => ({key: normalizeWord(w.w), score: score(w)})).filter(x => x.score >= 2).sort((a, b) => b.score - a.score).slice(0, limit).map(x => x.key)
}

/** Pontuação de takes de uma mesma fala: completa, sem hesitações, bem audível, sem pausas internas longas. */
export function scoreTake(sentenceIndexes, sentences, {loudness = 0} = {}) {
  const used = sentenceIndexes.map(i => sentences[i]).filter(Boolean)
  if (!used.length) return 0
  const words = used.flatMap(s => s.words)
  const fillers = fillerRanges(words, {strict: false}).length
  const longest = used.reduce((max, s) => Math.max(max, ...s.words.slice(1).map((w, i) => w.s - s.words[i].e), 0), 0)
  const complete = /[.!?…]$/.test(used.at(-1).text) ? 1 : 0
  return +(5 + complete * 1.5 - fillers * 0.6 - Math.max(0, longest - 0.8) * 1.2 + Math.min(1, words.length / 25) + loudness * 0.01).toFixed(3)
}

/** Une intervalos sobrepostos ou muito próximos. */
export function mergeRanges(ranges, tolerance = 0.001) {
  const sorted = [...ranges].filter(r => r.end > r.start).sort((a, b) => a.start - b.start)
  const out = []
  for (const range of sorted) {
    const last = out.at(-1)
    if (last && range.start <= last.end + tolerance) last.end = Math.max(last.end, range.end)
    else out.push({...range})
  }
  return out
}

export function subtractRanges(base, cuts) {
  const result = []
  const sorted = mergeRanges(cuts)
  for (const range of base) {
    let cursor = range.start
    for (const cut of sorted) {
      if (cut.end <= cursor) continue
      if (cut.start >= range.end) break
      if (cut.start > cursor) result.push({start: cursor, end: Math.min(cut.start, range.end)})
      cursor = Math.max(cursor, cut.end)
    }
    if (cursor < range.end) result.push({start: cursor, end: range.end})
  }
  return result
}

/** Ajusta um instante para o vale de energia mais próximo (evita cortar palavras). `envelope` = {step, values}. */
export function snapToValley(time, envelope, radius = 0.08) {
  if (!envelope?.values?.length) return time
  const {step, values} = envelope
  const from = Math.max(0, Math.floor((time - radius) / step))
  const to = Math.min(values.length - 1, Math.ceil((time + radius) / step))
  let best = Math.round(time / step), bestValue = Infinity
  for (let i = from; i <= to; i++) {
    const penalty = Math.abs(i * step - time) * 0.002
    if (values[i] + penalty < bestValue) {bestValue = values[i] + penalty; best = i}
  }
  return +(best * step).toFixed(4)
}
