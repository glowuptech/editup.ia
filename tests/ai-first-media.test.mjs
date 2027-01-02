import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import { mkdtemp, rm, readFile, writeFile, symlink, readdir, realpath } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { probeMedia, renderCutSequence } from '../lib/ai-first/media/index.mjs'

const run = promisify(execFile)
let dir, red, blue, silent, outside, rootOptions
const ffmpegPath = process.env.EDITUP_FFMPEG_PATH || 'ffmpeg'
const ffprobePath = process.env.EDITUP_FFPROBE_PATH || 'ffprobe'
const tools = { ffmpegPath, ffprobePath }

async function makeVideo(file, color, tone) {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n',
    '-f', 'lavfi', '-i', `color=${color}:size=320x240:rate=30:duration=3`]
  if (tone) args.push('-f', 'lavfi', '-i', `sine=frequency=${tone}:sample_rate=48000:duration=3`, '-c:a', 'aac')
  args.push('-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '2', file)
  await run(ffmpegPath, args, { timeout: 30_000 })
}

before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'editup media test '))
  outside = await mkdtemp(path.join(os.tmpdir(), 'editup-media-outside-'))
  red = path.join(dir, "vermelho João's.mp4")
  blue = path.join(dir, 'blue.mp4')
  silent = path.join(dir, 'silent.mp4')
  rootOptions = { ...tools, allowedRoot: dir }
  await Promise.all([makeVideo(red, 'red', 440), makeVideo(blue, 'blue', 880), makeVideo(silent, 'green', null)])
})

after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
  if (outside) await rm(outside, { recursive: true, force: true })
})

function plan(outputPath, cuts, assets = [{ id: 'a', path: red }, { id: 'b', path: blue }, { id: 'c', path: silent }]) {
  return { outputPath, assets, cuts, fps: 30, width: 192, height: 192, fit: 'cover' }
}

function cut(assetId, startFrame, endFrame) {
  return { assetId, startFrame, endFrame }
}

async function pixelAt(file, time) {
  const { stdout } = await run(ffmpegPath, ['-v', 'error', '-ss', String(time), '-i', file, '-frames:v', '1',
    '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { encoding: 'buffer' })
  assert.equal(stdout.length, 3)
  return [...stdout]
}

async function soundAt(file, time) {
  const { stdout } = await run(ffmpegPath, ['-v', 'error', '-ss', String(time), '-i', file,
    '-t', '0.2', '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], { encoding: 'buffer' })
  let crossings = 0, squareSum = 0
  for (let i = 0; i < stdout.length - 1; i += 2) {
    const sample = stdout.readInt16LE(i)
    squareSum += sample * sample
    if (i >= 2 && sample > 0 && stdout.readInt16LE(i - 2) <= 0) crossings++
  }
  return { hz: crossings / 0.2, rms: Math.sqrt(squareSum / (stdout.length / 2)) }
}

test('probe real local videos and distinguish linked audio from silent source', async () => {
  const withAudio = await probeMedia(red, rootOptions)
  const withoutAudio = await probeMedia(silent, rootOptions)
  assert.equal(withAudio.width, 320)
  assert.equal(withAudio.height, 240)
  assert.equal(withAudio.fps, 30)
  assert.equal(withAudio.durationSeconds, 3)
  assert.equal(withAudio.hasAudio, true)
  assert.equal(withoutAudio.hasAudio, false)
  assert.equal(withoutAudio.audioStreamIndex, null)
})

test('cuts render actual media in order, retain linked A/V, synthesize silent padding and pass full decode', async () => {
  const output = path.join(dir, 'ordered.mp4')
  const beforeHash = createHash('sha256').update(await readFile(red)).digest('hex')
  const result = await renderCutSequence(plan(output, [cut('b', 15, 45), cut('a', 30, 60), cut('c', 0, 30)]), rootOptions)
  assert.equal(result.outputPath, await realpath(output))
  assert.equal(result.durationFrames, 90)
  assert.equal(result.probe.videoCodec, 'h264')
  assert.equal(result.probe.audioCodec, 'aac')
  assert.equal(result.qa.decodedFrames, 90)
  assert.equal(result.qa.expectedFrames, 90)
  assert.equal(result.qa.ok, true)
  assert(Object.values(result.qa.checks).every(Boolean))
  assert.equal(result.sha256, createHash('sha256').update(await readFile(output)).digest('hex'))
  assert.equal(beforeHash, createHash('sha256').update(await readFile(red)).digest('hex'), 'source not altered')
  const [br, bg, bb] = await pixelAt(output, 0.4)
  const [rr, rg, rb] = await pixelAt(output, 1.4)
  const [gr, gg, gb] = await pixelAt(output, 2.4)
  assert(bb > 150 && br < 60 && bg < 60)
  assert(rr > 150 && rb < 60 && rg < 60)
  assert(gg > 80 && gr < 60 && gb < 60)
  const high = await soundAt(output, 0.4)
  const low = await soundAt(output, 1.4)
  const absent = await soundAt(output, 2.4)
  assert(Math.abs(high.hz - 880) < 30 && high.rms > 100)
  assert(Math.abs(low.hz - 440) < 30 && low.rms > 100)
  assert(absent.rms < 10)
  assert(!(await readdir(dir)).some(name => name.startsWith('.editup-render-')), 'staging directories cleaned')
})

test('seeking source offsets does not replay the start of a clip', async () => {
  const changing = path.join(dir, 'changing.mp4')
  await run(ffmpegPath, ['-v', 'error', '-nostdin', '-n',
    '-f', 'lavfi', '-i', 'color=red:size=320x240:rate=30:duration=1',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1',
    '-f', 'lavfi', '-i', 'color=blue:size=320x240:rate=30:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000:duration=2',
    '-filter_complex', '[0:v][1:a][2:v][3:a]concat=n=2:v=1:a=1[v][a]',
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-threads', '2', '-c:a', 'aac', changing])
  const output = path.join(dir, 'seek.mp4')
  await renderCutSequence(plan(output, [cut('changing', 45, 75)], [{ id: 'changing', path: changing }]), rootOptions)
  const [r, g, b] = await pixelAt(output, 0.4)
  assert(b > 150 && r < 60 && g < 60)
  const sound = await soundAt(output, 0.4)
  assert(Math.abs(sound.hz - 880) < 30 && sound.rms > 100)
})

test('one-frame cuts have exact decoded duration and an audio stream', async () => {
  const output = path.join(dir, 'short-cuts.mp4')
  const result = await renderCutSequence(plan(output, [cut('a', 0, 1), cut('b', 12, 13), cut('c', 20, 21)]), rootOptions)
  assert.equal(result.qa.decodedFrames, 3)
  assert.equal(result.probe.hasAudio, true)
})

test('invalid ranges and out-of-bounds cuts fail without output', async () => {
  const output = path.join(dir, 'invalid.mp4')
  for (const cuts of [[cut('a', 15, 14)], [cut('a', 89, 91)], [cut('x', 0, 10)], [cut('a', 0.5, 20)]]) {
    await assert.rejects(renderCutSequence(plan(output, cuts), rootOptions), /Corte inválido|ultrapassa/)
  }
  assert(!(await readdir(dir)).includes('invalid.mp4'))
})

test('root containment and existing outputs fail closed', async () => {
  const escaped = path.join(outside, 'escape.mp4')
  await makeVideo(escaped, 'black', null)
  await assert.rejects(probeMedia(escaped, rootOptions), /fora da raiz/)
  await assert.rejects(probeMedia(red, tools), /raiz local autorizada/)
  await assert.rejects(probeMedia('https://example.invalid/video.mp4', rootOptions), /arquivo de vídeo local/)
  await assert.rejects(renderCutSequence(plan(path.join(outside, 'new.mp4'), [cut('a', 0, 30)]), rootOptions), /fora da raiz/)
  if (process.platform !== 'win32') {
    const escapeLink = path.join(dir, 'escape-link.mp4')
    await symlink(escaped, escapeLink)
    await assert.rejects(probeMedia(escapeLink, rootOptions), /fora da raiz/)
  }
  const existing = path.join(dir, 'existing.mp4')
  await writeFile(existing, 'existing artifact')
  await assert.rejects(renderCutSequence(plan(existing, [cut('a', 0, 30)]), rootOptions), /já existe/)
  assert.equal(await readFile(existing, 'utf8'), 'existing artifact')
})

test('cancelled or corrupt input never publishes output', async () => {
  const output = path.join(dir, 'failed.mp4')
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(renderCutSequence(plan(output, [cut('a', 0, 30)]), { ...rootOptions, signal: abort.signal }), /cancelada/)
  const bad = path.join(dir, 'bad.mp4')
  await writeFile(bad, 'not mp4')
  await assert.rejects(renderCutSequence(plan(output, [cut('bad', 0, 15)], [{ id: 'bad', path: bad }]), rootOptions), /Ferramenta de mídia falhou/)
  assert(!(await readdir(dir)).includes('failed.mp4'))
})
