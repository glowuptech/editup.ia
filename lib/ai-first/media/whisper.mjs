import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createReadStream, existsSync } from 'node:fs'
import { mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { probeMedia } from './index.mjs'

const execute = promisify(execFile)
const require = createRequire(import.meta.url)
const ALLOWED_FORMATS = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mpeg'
const MAX_SECONDS = 600
const MAX_MODEL_BYTES = 8 * 1024 ** 3
const MAX_JSON_BYTES = 16 * 1024 ** 2
const TIME_TOLERANCE = 0.25
const assetPattern = /^[A-Za-z0-9_-]{1,80}$/
const languagePattern = /^[a-z]{2,3}$/

// Static, audited program, not generated from the brief or transcript. -I prevents importing user/cwd modules.
// The local path bypasses Whisper's named-model downloader. No API, pip install or automatic model pull.
// Audio is decoded by the separately authorized FFmpeg executable; Whisper receives a NumPy array,
// avoiding its own FFmpeg lookup and making configured Windows executable paths work.
const WHISPER_PROGRAM = [
  'import json, os, sys, wave',
  'import numpy as np',
  'import torch',
  'import whisper',
  'model_path, wav_path, result_path, requested_device, language = sys.argv[1:]',
  'if not os.path.isabs(model_path) or not os.path.isfile(model_path):',
  '    raise RuntimeError("Local Whisper checkpoint missing")',
  'device = ("cuda" if torch.cuda.is_available() else "cpu") if requested_device == "auto" else requested_device',
  'if device == "cuda" and not torch.cuda.is_available():',
  '    raise RuntimeError("CUDA unavailable; choose cpu or auto")',
  'torch.set_num_threads(min(4, max(1, os.cpu_count() or 1)))',
  'with wave.open(wav_path, "rb") as wav:',
  '    if wav.getnchannels() != 1 or wav.getsampwidth() != 2 or wav.getframerate() != 16000:',
  '        raise RuntimeError("Unexpected PCM format")',
  '    audio = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768.0',
  'if not len(audio):',
  '    raise RuntimeError("Empty audio stream")',
  'model = whisper.load_model(model_path, device=device)',
  'result = model.transcribe(audio, task="transcribe", language=None if language == "auto" else language,',
  '    fp16=device == "cuda", word_timestamps=True, temperature=0.0, verbose=None, condition_on_previous_text=False)',
  'segments = []',
  'for segment in result.get("segments", []):',
  '    words = [{"word": str(w["word"]), "start": float(w["start"]), "end": float(w["end"])} for w in segment.get("words", [])]',
  '    segments.append({"text": str(segment["text"]), "start": float(segment["start"]), "end": float(segment["end"]), "words": words})',
  'payload = {"text": str(result.get("text", "")), "language": str(result["language"]), "segments": segments,',
  '    "device": device, "engineVersion": str(getattr(whisper, "__version__", "unknown"))}',
  'with open(result_path, "x", encoding="utf-8") as output:',
  '    json.dump(payload, output, ensure_ascii=False, allow_nan=False)',
].join('\n')

function validateAsset(assetId, fps) {
  if (typeof assetId !== 'string' || !assetPattern.test(assetId) ||
      !Number.isSafeInteger(fps) || fps < 1 || fps > 60) throw new Error('Identificador de mídia ou taxa de quadros inválidos.')
}

function validateLanguage(language) {
  if (typeof language !== 'string' || !(language === 'auto' || languagePattern.test(language))) {
    throw new Error('Idioma inválido; utilize auto ou o código Whisper, por exemplo pt.')
  }
}

function remaining(deadline, signal) {
  signal?.throwIfAborted()
  const ms = deadline - Date.now()
  if (ms < 1) throw new Error('Prazo da transcrição local esgotado.')
  return ms
}

async function run(executable, args, { deadline, signal, env }) {
  const timeout = remaining(deadline, signal)
  try {
    return await execute(executable, args, {
      timeout, signal, env, shell: false, windowsHide: true, encoding: 'utf8',
      maxBuffer: 1024 * 1024, killSignal: 'SIGKILL',
    })
  } catch (cause) {
    if (signal?.aborted) throw new Error('Transcrição local cancelada.')
    if (cause.killed || Date.now() >= deadline) throw new Error('Prazo da transcrição local esgotado.')
    const detail = String(cause.stderr || cause.code || cause.message || '').slice(-2000)
    throw new Error(`Transcrição local falhou: ${detail}`)
  }
}

function sanitizedEnv() {
  const allowed = new Set(['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'LOCALAPPDATA',
    'APPDATA', 'PROGRAMDATA', 'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH', 'CUDA_VISIBLE_DEVICES', 'CUDA_PATH', 'OMP_NUM_THREADS',
    'MKL_NUM_THREADS', 'NUMBER_OF_PROCESSORS', 'SYSTEMDRIVE', 'COMSPEC', 'PATHEXT'])
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => allowed.has(k.toUpperCase()) || /^CUDA_PATH_V\d+_\d+$/i.test(k)))
  return { ...env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_DATASETS_OFFLINE: '1', TORCH_FORCE_WEIGHTS_ONLY_LOAD: '1' }
}

function ffmpegExecutable(options) {
  if (options.ffmpegPath || process.env.EDITUP_FFMPEG_PATH) return options.ffmpegPath || process.env.EDITUP_FFMPEG_PATH
  try {
    const bundled = require('ffmpeg-static')
    if (typeof bundled === 'string' && existsSync(bundled)) return bundled
  } catch {}
  return 'ffmpeg'
}

function trustedAbsolute(value, label, extension) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || (extension && path.extname(value).toLowerCase() !== extension)) {
    throw new Error(`${label} deve ser um caminho local absoluto${extension ? ` (${extension})` : ''}.`)
  }
  return value
}

async function modelInfo(options, deadline) {
  const configuredModel = trustedAbsolute(options.modelPath ?? process.env.EDITUP_WHISPER_MODEL_PATH, 'O checkpoint Whisper', '.pt')
  const modelPath = await realpath(configuredModel)
  const info = await stat(modelPath)
  if (!info.isFile() || info.size < 1 || info.size > MAX_MODEL_BYTES) throw new Error('Checkpoint Whisper inválido ou acima de 8 GiB.')
  const expected = options.modelSha256 || process.env.EDITUP_WHISPER_MODEL_SHA256 || undefined
  if (expected !== undefined && (typeof expected !== 'string' || !/^[0-9a-f]{64}$/i.test(expected))) throw new Error('SHA-256 esperado do checkpoint inválido.')
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(modelPath, { signal: options.signal })) {
    remaining(deadline, options.signal)
    hash.update(chunk)
  }
  const sha256 = hash.digest('hex')
  if (expected !== undefined && expected.toLowerCase() !== sha256) throw new Error('SHA-256 do checkpoint Whisper não corresponde à configuração.')
  return { modelPath, sha256 }
}

function timeRange(item, duration, label) {
  if (!item || typeof item.start !== 'number' || typeof item.end !== 'number' ||
      !Number.isFinite(item.start) || !Number.isFinite(item.end) ||
      item.start < -TIME_TOLERANCE || item.end < item.start || item.end > duration + TIME_TOLERANCE) {
    throw new Error(`Timestamps Whisper inválidos: ${label}.`)
  }
  return { start: Math.max(0, Math.min(duration, item.start)), end: Math.max(0, Math.min(duration, item.end)) }
}

function textValue(value, limit, label) {
  if (typeof value !== 'string' || value.length > limit) throw new Error(`Texto Whisper inválido: ${label}.`)
  return value.trim()
}

/**
 * Normalize real Whisper timed segments/words, independently testable. Times are source seconds.
 * Candidates are editable, conservative segment ranges in target frames, not approved edit instructions.
 * Adjacent quantization-overlapped segments are merged to avoid duplicate source frames.
 */
export function parseWhisperResult(raw, { assetId, fps, durationSeconds }) {
  validateAsset(assetId, fps)
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > MAX_SECONDS) throw new Error('Duração da origem inválida para transcrição.')
  const maxFrame = Math.floor(durationSeconds * fps + 1e-7)
  if (!raw || typeof raw !== 'object' || typeof raw.language !== 'string' ||
      !languagePattern.test(raw.language) || !Array.isArray(raw.segments) || raw.segments.length > 12000) {
    throw new Error('JSON Whisper inválido.')
  }
  const text = textValue(raw.text, 2_000_000, 'transcrição')
  const segments = []
  const words = []
  let previousStart = -Infinity, previousWordStart = -Infinity
  for (const [index, segment] of raw.segments.entries()) {
    let { start, end } = timeRange(segment, durationSeconds, `segmento ${index}`)
    const content = textValue(segment.text, 10000, `segmento ${index}`)
    if (start + TIME_TOLERANCE < previousStart) throw new Error('Segmentos Whisper fora de ordem.')
    previousStart = start
    if (!Array.isArray(segment.words) || segment.words.length > 3000) throw new Error('JSON Whisper sem timestamps por palavra válidos.')
    if (!content) {
      if (segment.words.length !== 0) throw new Error('Segmento Whisper vazio com palavras inconsistentes.')
      continue // Whisper explicitly clears instantaneous/empty segments.
    }
    if (end <= start) throw new Error('Segmento Whisper com texto e duração zero.')
    const timedWords = []
    for (const item of segment.words) {
      let times = timeRange(item, durationSeconds, 'palavra')
      const word = textValue(item.word, 500, 'palavra')
      if (!word) continue
      if (times.start < start - TIME_TOLERANCE || times.end > end + TIME_TOLERANCE ||
          times.start + TIME_TOLERANCE < previousWordStart) throw new Error('Palavra Whisper fora do segmento ou fora de ordem.')
      previousWordStart = times.start
      // Whisper can report instantaneous punctuation and overlapping words. Retain observed timestamps;
      // expand the segment for small rounding differences, never estimate an unobserved timestamp.
      start = Math.min(start, times.start)
      end = Math.max(end, times.end)
      timedWords.push({ word, ...times })
      if (words.length + timedWords.length > 100000) throw new Error('Transcrição contém palavras demais.')
    }
    if (!timedWords.length) throw new Error('Whisper não retornou timestamps de palavras para o segmento com texto.')
    segments.push({ text: content, start, end, words: timedWords })
    words.push(...timedWords)
  }
  if ((Boolean(text) !== Boolean(segments.length))) throw new Error('Texto da transcrição e segmentos Whisper inconsistentes.')
  const candidates = []
  for (const segment of segments) {
    // Padding reduces hard cuts immediately on phonemes; merge only if padded frame intervals overlap.
    const startFrame = Math.max(0, Math.floor((segment.start - 0.10) * fps + 1e-7))
    const endFrame = Math.min(maxFrame, Math.ceil((segment.end + 0.12) * fps - 1e-7))
    if (endFrame <= startFrame) continue
    const previous = candidates.at(-1)
    if (previous && startFrame < previous.endFrame) {
      previous.endFrame = Math.max(previous.endFrame, endFrame)
      previous.startFrame = Math.min(previous.startFrame, startFrame)
      previous.text += ' ' + segment.text
    } else {
      candidates.push({ assetId, startFrame, endFrame, text: segment.text })
    }
  }
  return { assetId, language: raw.language, text, segments, words, candidates }
}

/**
 * Local ASR only. Tool/checkpoint paths must be configured by the trusted operator, never the AI.
 * Install openai-whisper/PyTorch in a trusted Python venv and place a trusted official checkpoint
 * ahead of time. Set modelSha256 to that checkpoint's published hash when possible.
 * CPU by default, auto uses CUDA if available and CPU otherwise; explicit CUDA errors fail closed.
 */
export async function transcribeLocalWhisper(asset, options = {}) {
  if (!asset || typeof asset !== 'object') throw new Error('Mídia Whisper inválida.')
  const { assetId, fps, language = 'auto' } = asset
  validateAsset(assetId, fps)
  validateLanguage(language)
  const pythonPath = trustedAbsolute(options.pythonPath ?? process.env.EDITUP_WHISPER_PYTHON, 'O interpretador Python')
  if (!(await stat(pythonPath)).isFile()) throw new Error('Interpretador Python inválido.')
  const requestedDevice = options.device ?? process.env.EDITUP_WHISPER_DEVICE ?? 'cpu'
  if (!['cpu', 'auto', 'cuda'].includes(requestedDevice)) throw new Error('Dispositivo Whisper inválido.')
  const timeoutMs = options.timeoutMs ?? 900_000
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600_000) throw new Error('Limite de tempo Whisper inválido.')
  const deadline = Date.now() + timeoutMs
  const source = await probeMedia(asset.path, { ...options, timeoutMs: remaining(deadline, options.signal) })
  if (!source.hasAudio) throw new Error('Origem sem faixa de áudio para transcrição.')
  if (source.durationSeconds > MAX_SECONDS) throw new Error('Transcrição local aceita até 600 segundos por origem nesta versão.')
  const model = await modelInfo(options, deadline)
  const dir = await mkdtemp(path.join(await realpath(options.allowedRoot), '.editup-whisper-'))
  try {
    const wav = path.join(dir, 'source.wav')
    const resultPath = path.join(dir, 'result.json')
    const env = sanitizedEnv()
    await run(ffmpegExecutable(options), [
      '-v', 'error', '-nostdin', '-n', '-protocol_whitelist', 'file', '-format_whitelist', ALLOWED_FORMATS,
      '-threads', '1', '-i', source.path, '-map', `0:${source.audioStreamIndex}`, '-vn', '-sn', '-dn',
      '-af', 'aresample=16000:async=1:first_pts=0', '-t', source.durationSeconds.toFixed(9),
      '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav,
    ], { deadline, signal: options.signal, env })
    await run(pythonPath, ['-I', '-c', WHISPER_PROGRAM, model.modelPath, wav, resultPath, requestedDevice, language],
      { deadline, signal: options.signal, env })
    const resultInfo = await stat(resultPath)
    if (!resultInfo.isFile() || resultInfo.size < 1 || resultInfo.size > MAX_JSON_BYTES) throw new Error('Resultado Whisper ausente ou acima do limite.')
    const raw = JSON.parse(await readFile(resultPath, 'utf8'))
    if (!['cpu', 'cuda'].includes(raw.device) || (requestedDevice !== 'auto' && raw.device !== requestedDevice) ||
        typeof raw.engineVersion !== 'string' || raw.engineVersion.length > 100) throw new Error('Proveniência da inferência Whisper inválida.')
    remaining(deadline, options.signal)
    const transcript = parseWhisperResult(raw, { assetId, fps, durationSeconds: source.durationSeconds })
    return { ...transcript, provenance: { engine: 'openai-whisper', engineVersion: raw.engineVersion, device: raw.device, modelSha256: model.sha256 } }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
