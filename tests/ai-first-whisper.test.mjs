import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { parseWhisperResult, transcribeLocalWhisper } from '../lib/ai-first/media/whisper.mjs'

const run = promisify(execFile)
const ffmpegPath = process.env.EDITUP_FFMPEG_PATH || 'ffmpeg'
const ffprobePath = process.env.EDITUP_FFPROBE_PATH || 'ffprobe'
const input = { assetId: 'source', fps: 30, durationSeconds: 5 }
const fixture = {
  text: ' Olá mundo. Tudo bem?',
  language: 'pt',
  segments: [
    { start: 1.25, end: 2.17, text: ' Olá mundo.', words: [
      { start: 1.25, end: 1.53, word: ' Olá' },
      { start: 1.55, end: 2.17, word: ' mundo.' },
    ] },
    { start: 3.6, end: 4.98, text: ' Tudo bem?', words: [
      { start: 3.6, end: 4.05, word: ' Tudo' },
      { start: 4.1, end: 4.98, word: ' bem?' },
    ] },
  ],
}
const clone = () => structuredClone(fixture)

test('Whisper JSON fixture parser preserves real-format timed words and quantizes bounded frame candidates', () => {
  const result = parseWhisperResult(fixture, input)
  assert.equal(result.text, 'Olá mundo. Tudo bem?')
  assert.equal(result.language, 'pt')
  assert.deepEqual(result.words, [
    { word: 'Olá', start: 1.25, end: 1.53 }, { word: 'mundo.', start: 1.55, end: 2.17 },
    { word: 'Tudo', start: 3.6, end: 4.05 }, { word: 'bem?', start: 4.1, end: 4.98 },
  ])
  assert.deepEqual(result.candidates, [
    { assetId: 'source', startFrame: 34, endFrame: 69, text: 'Olá mundo.' },
    { assetId: 'source', startFrame: 105, endFrame: 150, text: 'Tudo bem?' },
  ])
  assert.equal(result.segments[1].words[1].word, 'bem?')
})

test('small timing overshoot is clamped and overlapping candidate padding merged', () => {
  const result = parseWhisperResult({
    language: 'pt', text: 'um dois',
    segments: [
      { start: 0, end: 0.51, text: 'um', words: [{ start: -0.01, end: 0.51, word: 'um' }] },
      { start: 0.6, end: 1.03, text: 'dois', words: [{ start: 0.6, end: 1.02, word: 'dois' }] },
    ],
  }, { assetId: 'a', fps: 30, durationSeconds: 1 })
  assert.deepEqual(result.candidates, [{ assetId: 'a', startFrame: 0, endFrame: 30, text: 'um dois' }])
  assert.equal(result.words[0].start, 0)
  assert.equal(result.words[1].end, 1)
})

test('empty segments and no-speech return no candidates, never fabricate words', () => {
  const result = parseWhisperResult({ language: 'pt', text: '', segments: [
    { text: '', start: 0, end: 0, words: [] },
  ] }, input)
  assert.deepEqual(result.segments, [])
  assert.deepEqual(result.words, [])
  assert.deepEqual(result.candidates, [])
})

test('reject malformed or hallucinated-out-of-bounds transcript contracts', () => {
  for (const change of [
    r => { r.segments[0].start = '1.25' },
    r => { r.segments[0].words[0].start = NaN },
    r => { r.segments[0].words[0].end = 6 },
    r => { r.segments[0].words = [] },
    r => { delete r.segments[0].words },
    r => { r.segments.reverse() },
    r => { r.text = '' },
    r => { r.language = 'unknown' },
  ]) {
    const raw = clone()
    change(raw)
    assert.throws(() => parseWhisperResult(raw, input), /Whisper|transcrição/)
  }
})

let dir, video, silent, checkpoint, pythonPath
before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'editup-whisper-test-'))
  video = path.join(dir, 'speechless-tone.mp4')
  silent = path.join(dir, 'silent.mp4')
  checkpoint = path.join(dir, 'invalid-local-fixture.pt')
  await writeFile(checkpoint, 'intentionally not a valid Whisper checkpoint')
  const generate = (file, audio) => {
    const args = ['-v', 'error', '-n', '-f', 'lavfi', '-i', 'color=blue:size=160x120:rate=30:duration=1']
    if (audio) args.push('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1', '-c:a', 'aac')
    args.push('-c:v', 'libx264', '-threads', '1', '-t', '1', file)
    return run(ffmpegPath, args, { timeout: 15000 })
  }
  await Promise.all([generate(video, true), generate(silent, false)])
  // A real local interpreter for negative execution tests, never an imitation of Whisper.
  const candidates = [process.env.EDITUP_WHISPER_PYTHON, 'python3', 'python'].filter(Boolean)
  for (const candidate of candidates) {
    try {
      const { stdout } = await run(candidate, ['-I', '-c', 'import sys; print(sys.executable)'], { timeout: 5000 })
      const result = stdout.trim()
      if (path.isAbsolute(result)) { pythonPath = result; break }
    } catch {}
  }
})
after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

const asset = file => ({ assetId: 'tone', path: file, fps: 30 })
const options = extra => ({ allowedRoot: dir, pythonPath, modelPath: checkpoint, ffmpegPath, ffprobePath, ...extra })

test('requires an absolute trusted Python path and explicit local .pt, not a remote model nickname', async t => {
  await assert.rejects(transcribeLocalWhisper(asset(video), options({ pythonPath: 'python' })), /interpretador Python/)
  if (!pythonPath) return t.skip('Python not installed: only configuration check was possible.')
  await assert.rejects(transcribeLocalWhisper(asset(video), options({ modelPath: 'tiny' })), /checkpoint Whisper/)
  await assert.rejects(transcribeLocalWhisper(asset(video), options({ modelPath: 'https://example.invalid/model.pt' })), /checkpoint Whisper/)
  await assert.rejects(transcribeLocalWhisper(asset(video), options({ modelSha256: 'a'.repeat(64) })), /SHA-256/)
  await assert.rejects(transcribeLocalWhisper(asset(silent), options()), /sem faixa de áudio/)
})

test('real tool execution on invalid local checkpoint fails closed and cleans staging (not inference validation)', async t => {
  if (!pythonPath) return t.skip('Python not installed.')
  const modelSha256 = createHash('sha256').update('intentionally not a valid Whisper checkpoint').digest('hex')
  await assert.rejects(
    transcribeLocalWhisper(asset(video), options({ modelSha256, device: 'cpu', timeoutMs: 30000 })),
    /Transcrição local falhou|Prazo da transcrição local esgotado/,
  )
  assert(!(await readdir(dir)).some(name => name.startsWith('.editup-whisper-')))
})
