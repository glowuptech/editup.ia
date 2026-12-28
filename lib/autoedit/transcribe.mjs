// Transcrição com timestamps por palavra (OpenAI whisper-1, verbose_json). Divide em blocos nos silêncios e reaproveita cache.
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {extractWav, cacheRoot} from './analyze-node.mjs'

const MAX_CHUNK = 540 // s por requisição (WAV 16 kHz mono ≈ 17 MB, abaixo do limite de 25 MB)
const MIN_AUDIO = 0.3

export function planChunks(duration, silences, max = MAX_CHUNK) {
  if (duration <= max) return [{start: 0, end: duration}]
  const chunks = []
  let start = 0
  while (duration - start > max) {
    const limit = start + max
    const candidates = silences.filter(s => (s.start + s.end) / 2 > start + max * 0.6 && (s.start + s.end) / 2 < limit)
    const cut = candidates.length ? (candidates.at(-1).start + candidates.at(-1).end) / 2 : limit
    chunks.push({start, end: cut})
    start = cut
  }
  chunks.push({start, end: duration})
  return chunks
}

async function callWhisper({wav, key, language, prompt, signal, fetchImpl = fetch}) {
  const form = new FormData()
  form.append('file', new Blob([await readFile(wav)], {type: 'audio/wav'}), path.basename(wav))
  form.append('model', 'whisper-1')
  form.append('response_format', 'verbose_json')
  form.append('timestamp_granularities[]', 'word')
  form.append('timestamp_granularities[]', 'segment')
  if (language && language !== 'auto') form.append('language', language)
  if (prompt) form.append('prompt', prompt.slice(-220))
  const response = await fetchImpl('https://api.openai.com/v1/audio/transcriptions', {method: 'POST', headers: {authorization: `Bearer ${key}`}, body: form, signal})
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw Object.assign(new Error(`Transcrição recusada pela OpenAI (${response.status}): ${body?.error?.message ?? 'erro desconhecido'}`), {status: response.status})
  }
  return response.json()
}

/**
 * @returns {{language:string, words:{w:string,s:number,e:number}[], text:string, chunks:number}}
 */
export async function transcribeAsset({file, duration, silences = [], key, language = 'auto', hash, signal, onProgress, fetchImpl}) {
  if (duration < MIN_AUDIO) return {language: language === 'auto' ? 'und' : language, words: [], text: '', chunks: 0}
  const chunks = planChunks(duration, silences).filter(c => c.end - c.start >= MIN_AUDIO)
  const words = []
  let detected = language, prompt = ''
  for (const [index, chunk] of chunks.entries()) {
    signal?.throwIfAborted()
    const wav = path.join(cacheRoot(), hash, `chunk_${index}.wav`)
    await extractWav(file, wav, {start: chunk.start, duration: chunk.end - chunk.start, signal})
    onProgress?.({index, total: chunks.length})
    const result = await callWhisper({wav, key, language, prompt, signal, fetchImpl})
    if (detected === 'auto') detected = result.language ?? 'auto'
    for (const word of result.words ?? []) {
      const s = chunk.start + Number(word.start), e = chunk.start + Number(word.end)
      if (Number.isFinite(s) && Number.isFinite(e) && e > s - 0.001) words.push({w: String(word.word).trim(), s: +s.toFixed(3), e: +Math.max(e, s + 0.02).toFixed(3)})
    }
    prompt = (result.text ?? '').trim()
  }
  words.sort((a, b) => a.s - b.s)
  // Whisper às vezes encavala palavras em ±40 ms: garante ordem estrita sem sobreposição
  for (let i = 1; i < words.length; i++) if (words[i].s < words[i - 1].e) words[i - 1].e = Math.max(words[i - 1].s + 0.02, words[i].s)
  return {language: detected, words: words.filter(w => w.w), text: words.map(w => w.w).join(' '), chunks: chunks.length}
}
