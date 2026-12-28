// Análise audiovisual real no Node (worker ou rota local): ffprobe, VAD por energia, silêncios, cenas, frames, loudness.
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir, readFile, writeFile, stat, open} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {ffmpegPath, ffprobePath} from '../ffmpeg-tools.mjs'
import {speechFromSilences} from './analysis-core.mjs'

export const cacheRoot = () => process.env.EDITUP_AUTOEDIT_CACHE || path.join(os.tmpdir(), 'editup-autoedit')

export function run(bin, args, {signal, input, onStderr, maxBuffer = 64 * 1024 * 1024} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {stdio: ['pipe', 'pipe', 'pipe'], signal})
    const out = [], err = []
    let outSize = 0
    child.stdout.on('data', chunk => {outSize += chunk.length; if (outSize <= maxBuffer) out.push(chunk)})
    child.stderr.on('data', chunk => {err.push(chunk); onStderr?.(chunk.toString())})
    child.on('error', reject)
    child.on('close', code => {
      const stdout = Buffer.concat(out), stderr = Buffer.concat(err).toString()
      if (code === 0) resolve({stdout, stderr})
      else reject(Object.assign(new Error(`${path.basename(bin)} saiu com código ${code}: ${stderr.slice(-600)}`), {stderr, code}))
    })
    if (input) child.stdin.end(input)
    else child.stdin.end()
  })
}

/** Hash barato e estável do conteúdo: tamanho + 3 amostras (início, meio, fim). */
export async function fileHash(file) {
  const {size} = await stat(file)
  const hash = createHash('sha1').update(String(size))
  const handle = await open(file, 'r')
  try {
    for (const position of [0, Math.max(0, Math.floor(size / 2) - 524288), Math.max(0, size - 1048576)]) {
      const buffer = Buffer.alloc(Math.min(1048576, size))
      const {bytesRead} = await handle.read(buffer, 0, buffer.length, position)
      hash.update(buffer.subarray(0, bytesRead))
    }
  } finally {await handle.close()}
  return hash.digest('hex').slice(0, 20)
}

export async function cached(hash, name, make) {
  const dir = path.join(cacheRoot(), hash)
  const file = path.join(dir, name)
  if (existsSync(file)) {
    try {return {value: JSON.parse(await readFile(file, 'utf8')), hit: true}} catch {/* recalcula */}
  }
  const value = await make()
  await mkdir(dir, {recursive: true})
  await writeFile(file, JSON.stringify(value))
  return {value, hit: false}
}

export async function probe(file, signal) {
  const {stdout} = await run(ffprobePath, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], {signal})
  const info = JSON.parse(stdout.toString())
  const video = info.streams.find(s => s.codec_type === 'video' && s.disposition?.attached_pic !== 1)
  const audio = info.streams.find(s => s.codec_type === 'audio')
  if (!video && !audio) throw new Error('O arquivo não contém vídeo nem áudio reconhecível.')
  const rotation = Number(video?.side_data_list?.find(d => 'rotation' in d)?.rotation ?? video?.tags?.rotate ?? 0)
  const swap = Math.abs(rotation) % 180 === 90
  const width = video ? (swap ? video.height : video.width) : 0
  const height = video ? (swap ? video.width : video.height) : 0
  const [num, den] = String(video?.avg_frame_rate ?? video?.r_frame_rate ?? '0/1').split('/').map(Number)
  const fps = den ? num / den : 0
  const duration = Number(info.format.duration ?? video?.duration ?? audio?.duration ?? 0)
  return {
    duration, width, height, fps: +fps.toFixed(3), rotation,
    orientation: !video ? 'audio' : width > height ? 'horizontal' : width < height ? 'vertical' : 'quadrado',
    hasVideo: Boolean(video), hasAudio: Boolean(audio), videoCodec: video?.codec_name ?? null, audioCodec: audio?.codec_name ?? null,
    sampleRate: Number(audio?.sample_rate ?? 0), bitrate: Number(info.format.bit_rate ?? 0), size: Number(info.format.size ?? 0),
  }
}

export async function extractWav(file, out, {start = 0, duration, signal} = {}) {
  await mkdir(path.dirname(out), {recursive: true})
  const args = ['-y', '-v', 'error', ...(start ? ['-ss', String(start)] : []), '-i', file, ...(duration ? ['-t', String(duration)] : []), '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', out]
  await run(ffmpegPath, args, {signal})
  return out
}

/** Envelope de energia (RMS em dB por janela) a partir do WAV 16 kHz mono: base do VAD e do ajuste de cortes. */
export async function energyEnvelope(wav, {step = 0.01, signal} = {}) {
  const {stdout} = await run(ffmpegPath, ['-v', 'error', '-i', wav, '-f', 's16le', '-ac', '1', '-ar', '16000', '-'], {signal, maxBuffer: 1024 * 1024 * 1024})
  const samples = new Int16Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.byteLength / 2))
  const window = Math.round(16000 * step)
  const values = []
  for (let i = 0; i + window <= samples.length; i += window) {
    let sum = 0
    for (let j = i; j < i + window; j++) sum += samples[j] * samples[j]
    values.push(10 * Math.log10(sum / window / (32768 * 32768) + 1e-10))
  }
  return {step, values}
}

/** VAD por energia com limiar adaptativo (percentis do envelope) e histerese. Devolve fala e silêncios. */
export function vadFromEnvelope(envelope, duration, {minSilence = 0.25, minSpeech = 0.12} = {}) {
  const {step, values} = envelope
  if (!values.length) return {speech: [], silences: [{start: 0, end: duration}], noiseFloor: -90, threshold: -90}
  const sorted = [...values].sort((a, b) => a - b)
  const floor = sorted[Math.floor(sorted.length * 0.1)]
  const peak = sorted[Math.floor(sorted.length * 0.95)]
  const threshold = Math.min(Math.max(floor + (peak - floor) * 0.25, floor + 6, -52), -26)
  const active = values.map(v => v > threshold)
  // suaviza buracos curtos (consoantes surdas) com fechamento morfológico
  const close = Math.round(0.12 / step)
  for (let i = 0; i < active.length; i++) {
    if (active[i]) continue
    let j = i
    while (j < active.length && !active[j]) j++
    if (i > 0 && j < active.length && j - i <= close) for (let k = i; k < j; k++) active[k] = true
    i = j
  }
  const speech = []
  let from = -1
  active.forEach((on, i) => {
    if (on && from < 0) from = i
    if ((!on || i === active.length - 1) && from >= 0) {
      const to = on ? i + 1 : i
      if ((to - from) * step >= minSpeech) speech.push({start: +(from * step).toFixed(3), end: +Math.min(duration, to * step).toFixed(3)})
      from = -1
    }
  })
  const silences = []
  let cursor = 0
  for (const range of speech) {
    if (range.start - cursor >= minSilence) silences.push({start: +cursor.toFixed(3), end: range.start})
    cursor = range.end
  }
  if (duration - cursor >= minSilence) silences.push({start: +cursor.toFixed(3), end: +duration.toFixed(3)})
  return {speech, silences, noiseFloor: +floor.toFixed(1), threshold: +threshold.toFixed(1)}
}

export async function measureLoudness(file, signal) {
  const {stderr} = await run(ffmpegPath, ['-v', 'info', '-nostats', '-i', file, '-vn', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], {signal})
  const json = stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1)
  try {
    const m = JSON.parse(json)
    return {lufs: Number(m.input_i), truePeak: Number(m.input_tp), range: Number(m.input_lra), threshold: Number(m.input_thresh)}
  } catch {return {lufs: null, truePeak: null, range: null}}
}

export async function detectScenes(file, duration, {threshold = 0.32, signal} = {}) {
  const {stderr} = await run(ffmpegPath, ['-v', 'info', '-nostats', '-i', file, '-an', '-vf', `select='gt(scene,${threshold})',showinfo`, '-f', 'null', '-'], {signal})
  const times = [...stderr.matchAll(/pts_time:([\d.]+)/g)].map(m => Number(m[1])).filter(t => t > 0.4 && t < duration - 0.4)
  const cuts = [0, ...times, duration]
  return cuts.slice(0, -1).map((start, i) => ({start: +start.toFixed(3), end: +cuts[i + 1].toFixed(3)})).filter(s => s.end - s.start > 0.2)
}

/** Amostragem econômica: um quadro por cena (meio) + um por intervalo máximo, limitado a `max` quadros. */
export function pickSampleTimes(duration, scenes, {max = 12, every = 8} = {}) {
  const times = new Set()
  for (const scene of scenes) times.add(+((scene.start + scene.end) / 2).toFixed(2))
  for (let t = 1; t < duration; t += every) times.add(+t.toFixed(2))
  const sorted = [...times].filter(t => t > 0 && t < duration).sort((a, b) => a - b)
  if (sorted.length <= max) return sorted
  const stride = sorted.length / max
  return Array.from({length: max}, (_, i) => sorted[Math.floor(i * stride)])
}

export async function extractFrames(file, times, outDir, {width = 448, signal} = {}) {
  await mkdir(outDir, {recursive: true})
  const files = []
  for (const t of times) {
    const out = path.join(outDir, `f_${String(Math.round(t * 100)).padStart(7, '0')}.jpg`)
    if (!existsSync(out)) await run(ffmpegPath, ['-y', '-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '4', out], {signal})
    files.push({t, file: out})
  }
  return files
}

/** Detecção de quadros pretos (para revisão e para evitar telas pretas acidentais). */
export async function detectBlack(file, {signal} = {}) {
  const {stderr} = await run(ffmpegPath, ['-v', 'info', '-nostats', '-i', file, '-an', '-vf', 'blackdetect=d=0.12:pix_th=0.06', '-f', 'null', '-'], {signal})
  return [...stderr.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)/g)].map(m => ({start: Number(m[1]), end: Number(m[2])}))
}

export {speechFromSilences}
