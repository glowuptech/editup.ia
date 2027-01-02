import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { stat, realpath, lstat, mkdtemp, rm, link } from 'node:fs/promises'
import path from 'node:path'

const execute = promisify(execFile)
const require = createRequire(import.meta.url)
const videoExtensions = new Set(['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi', '.ts', '.mpg', '.mpeg', '.3gp'])
// Explicit demuxer/protocol allowlist: no network sources, playlists, concat manifests or scripts.
const formatWhitelist = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mpeg'
const MAX_SOURCE_BYTES = 8 * 1024 ** 3
const MAX_CUTS = 32
const MAX_DURATION_SECONDS = 600
const SAMPLE_RATE = 48000
const positiveNumber = n => Number.isFinite(n) && n > 0
const seconds = n => n.toFixed(9)
const error = message => new Error(message)

function bundledExecutable(name) {
  // Leverage the existing application's static packages when present, but support standalone local installs.
  try {
    const value = require(name)
    const executable = typeof value === 'string' ? value : value?.path
    return executable && existsSync(executable) ? executable : undefined
  } catch {
    return undefined
  }
}

function tools(options) {
  // These values are trusted local configuration, never planner/model output.
  return {
    ffmpeg: options.ffmpegPath || process.env.EDITUP_FFMPEG_PATH || bundledExecutable('ffmpeg-static') || 'ffmpeg',
    ffprobe: options.ffprobePath || process.env.EDITUP_FFPROBE_PATH || bundledExecutable('ffprobe-static') || 'ffprobe',
  }
}

function abortIfNeeded(signal) {
  if (signal?.aborted) throw error('Operação de mídia cancelada.')
}

function deadlineFor(ms, defaultMs) {
  const value = ms ?? defaultMs
  if (!Number.isSafeInteger(value) || value < 1 || value > 3600_000) throw error('Limite de tempo de mídia inválido.')
  return Date.now() + value
}

async function run(executable, args, { signal, deadline, maxBuffer = 2 * 1024 * 1024 }) {
  abortIfNeeded(signal)
  const timeout = deadline - Date.now()
  if (timeout < 1) throw error('Prazo de processamento de mídia esgotado.')
  try {
    return await execute(executable, args, {
      timeout, signal, maxBuffer, shell: false, windowsHide: true,
      encoding: 'utf8', killSignal: 'SIGKILL',
    })
  } catch (cause) {
    if (signal?.aborted) throw error('Operação de mídia cancelada.')
    if (cause.killed || Date.now() >= deadline) throw error('Prazo de processamento de mídia esgotado.')
    const detail = String(cause.stderr || cause.code || cause.message || '').slice(0, 2000)
    throw error(`Ferramenta de mídia falhou: ${detail}`)
  }
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

async function authorizedRoot(allowedRoot) {
  if (typeof allowedRoot !== 'string' || !path.isAbsolute(allowedRoot)) throw error('A raiz local autorizada deve ser um caminho absoluto.')
  const requested = path.resolve(allowedRoot)
  const resolved = await realpath(requested)
  if (!(await stat(resolved)).isDirectory()) throw error('Raiz local autorizada inválida.')
  return { requested, resolved }
}

async function authorizedInput(filePath, root) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || !videoExtensions.has(path.extname(filePath).toLowerCase())) {
    throw error('A origem deve ser um arquivo de vídeo local em caminho absoluto.')
  }
  // Check both lexical containment and realpath containment (including symlinks/junctions).
  if (!inside(root.requested, path.resolve(filePath)) && !inside(root.resolved, path.resolve(filePath))) throw error('Origem fora da raiz local autorizada.')
  const resolved = await realpath(filePath)
  if (!inside(root.resolved, resolved)) throw error('Origem fora da raiz local autorizada.')
  const info = await stat(resolved)
  if (!info.isFile() || info.size < 1 || info.size > MAX_SOURCE_BYTES) throw error('Arquivo de origem inválido ou acima do limite.')
  return { path: resolved, sizeBytes: info.size }
}

async function authorizedOutput(outputPath, root) {
  if (typeof outputPath !== 'string' || !path.isAbsolute(outputPath) || path.extname(outputPath).toLowerCase() !== '.mp4') {
    throw error('O destino deve ser um novo MP4 local em caminho absoluto.')
  }
  if (!inside(root.requested, path.resolve(outputPath)) && !inside(root.resolved, path.resolve(outputPath))) throw error('Destino fora da raiz local autorizada.')
  const parent = await realpath(path.dirname(outputPath))
  if (!inside(root.resolved, parent) || !(await stat(parent)).isDirectory()) throw error('Destino fora da raiz local autorizada.')
  const target = path.join(parent, path.basename(outputPath))
  try {
    await lstat(target)
    throw error('O destino já existe; os arquivos existentes nunca serão sobrescritos.')
  } catch (cause) {
    if (cause.code !== 'ENOENT') throw cause
  }
  return target
}

function ratio(value) {
  const [num, den] = String(value || '').split('/').map(Number)
  return positiveNumber(num) && positiveNumber(den) ? num / den : null
}

function streamDuration(stream, format, allowFormat = true) {
  const direct = Number(stream.duration)
  if (positiveNumber(direct)) return direct
  const fromTicks = Number(stream.duration_ts) * ratio(stream.time_base)
  if (positiveNumber(fromTicks)) return fromTicks
  const fallback = Number(format.duration)
  return allowFormat && positiveNumber(fallback) ? fallback : null
}

async function probeCore(filePath, { root, ffprobe, signal, deadline }) {
  const file = await authorizedInput(filePath, root)
  const { stdout } = await run(ffprobe, [
    '-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', formatWhitelist,
    '-show_streams', '-show_format', '-of', 'json', file.path,
  ], { signal, deadline })
  const info = JSON.parse(stdout)
  const format = info.format || {}
  const video = info.streams?.find(s => s.codec_type === 'video' && s.disposition?.attached_pic !== 1)
  const audio = info.streams?.find(s => s.codec_type === 'audio')
  const duration = video && streamDuration(video, format)
  if (!video || !positiveNumber(duration) || !Number.isSafeInteger(video.index) ||
      !positiveNumber(video.width) || !positiveNumber(video.height) ||
      video.width * video.height > 48_000_000) throw error('Origem sem vídeo válido ou acima do limite de resolução.')
  return {
    ...file, format: format.format_name, durationSeconds: duration,
    width: video.width, height: video.height,
    fps: ratio(video.avg_frame_rate) ?? ratio(video.r_frame_rate),
    hasAudio: Boolean(audio), videoStreamIndex: video.index,
    audioStreamIndex: audio?.index ?? null,
    videoCodec: video.codec_name, audioCodec: audio?.codec_name ?? null,
    videoFrameCount: positiveNumber(Number(video.nb_frames)) ? Number(video.nb_frames) : null,
    audioDurationSeconds: audio ? streamDuration(audio, format, false) : null,
    audioStartSeconds: audio && Number.isFinite(Number(audio.start_time)) ? Number(audio.start_time) : null,
  }
}

/** Probe an authorized local video; allowedRoot is a trusted absolute path. */
export async function probeMedia(filePath, options = {}) {
  const deadline = deadlineFor(options.timeoutMs, 30_000)
  const root = await authorizedRoot(options.allowedRoot)
  return probeCore(filePath, { root, ...tools(options), signal: options.signal, deadline })
}

function validatePlan(plan) {
  if (!plan || typeof plan !== 'object') throw error('Plano de renderização inválido.')
  const { assets, cuts, fps, width, height, fit = 'contain' } = plan
  if (!Number.isSafeInteger(fps) || fps < 1 || fps > 60 ||
      ![width, height].every(n => Number.isSafeInteger(n) && n >= 2 && n <= 4096 && n % 2 === 0) ||
      !['contain', 'cover'].includes(fit)) throw error('Formato de saída inválido.')
  if (!Array.isArray(assets) || assets.length < 1 || assets.length > MAX_CUTS ||
      !Array.isArray(cuts) || cuts.length < 1 || cuts.length > MAX_CUTS) throw error('O plano deve ter de 1 a 32 mídias e cortes.')
  const paths = new Map()
  for (const a of assets) {
    if (!a || typeof a.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(a.id) || paths.has(a.id)) {
      throw error('Identificador de mídia inválido ou duplicado.')
    }
    paths.set(a.id, a.path)
  }
  let totalFrames = 0
  for (const cut of cuts) {
    if (!cut || !paths.has(cut.assetId) || !Number.isSafeInteger(cut.startFrame) ||
        !Number.isSafeInteger(cut.endFrame) || cut.startFrame < 0 ||
        cut.endFrame <= cut.startFrame || cut.endFrame > Number.MAX_SAFE_INTEGER / 1000) {
      throw error('Corte inválido. Use limites inteiros de quadros [startFrame,endFrame).')
    }
    totalFrames += cut.endFrame - cut.startFrame
    if (!Number.isSafeInteger(totalFrames) || totalFrames / fps > MAX_DURATION_SECONDS) throw error('Duração planejada acima do limite de 600 segundos.')
  }
  return { paths, totalFrames, fit }
}

function frameFilter(width, height, fit) {
  const scale = `scale=${width}:${height}:force_original_aspect_ratio=${fit === 'cover' ? 'increase' : 'decrease'}:force_divisible_by=2`
  const frame = fit === 'cover'
    ? `crop=${width}:${height}:(iw-ow)/2:(ih-oh)/2`
    : `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`
  return `${scale},${frame},setsar=1`
}

function buildRenderArgs(plan, sources, fit, temporaryOutput) {
  const { fps, width, height, cuts } = plan
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n', '-filter_complex_threads', '2']
  const filters = []
  for (const [index, cut] of cuts.entries()) {
    const source = sources.get(cut.assetId)
    const frames = cut.endFrame - cut.startFrame
    const duration = frames / fps
    const sampleCount = Math.round(duration * SAMPLE_RATE)
    args.push('-protocol_whitelist', 'file', '-format_whitelist', formatWhitelist, '-threads', '1',
      '-ss', seconds(cut.startFrame / fps), '-t', seconds(duration + 0.5), '-i', source.path)
    filters.push(`[${index}:${source.videoStreamIndex}]fps=fps=${fps}:start_time=0,${frameFilter(width, height, fit)},trim=end_frame=${frames},settb=AVTB,setpts=N/(${fps}*TB),format=yuv420p[v${index}]`)
    const baseAudio = source.hasAudio
      ? `[${index}:${source.audioStreamIndex}]aresample=${SAMPLE_RATE}:async=1:first_pts=0,aformat=sample_fmts=fltp:sample_rates=${SAMPLE_RATE}:channel_layouts=stereo`
      : `anullsrc=r=${SAMPLE_RATE}:cl=stereo,aformat=sample_fmts=fltp`
    filters.push(`${baseAudio},apad,atrim=end_sample=${sampleCount},asetpts=N/SR/TB[a${index}]`)
  }
  filters.push(`${cuts.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${cuts.length}:v=1:a=1[vcat][acat]`)
  filters.push(`[vcat]setpts=N/(${fps}*TB)[vout]`, '[acat]asetpts=N/SR/TB[aout]')
  args.push('-filter_complex', filters.join(';'), '-map', '[vout]', '-map', '[aout]',
    '-map_metadata', '-1', '-map_chapters', '-1',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-r', String(fps), '-fps_mode', 'cfr', '-threads', '2',
    '-c:a', 'aac', '-ar', String(SAMPLE_RATE), '-ac', '2', '-b:a', '160k',
    '-movflags', '+faststart', temporaryOutput)
  // Windows CreateProcess has a ~32K command line limit. Fail clearly rather than truncating argv.
  if (process.platform === 'win32' && args.reduce((n, s) => n + s.length + 4, 0) > 28_000) throw error('Comando excede o limite de caminhos no Windows; reduza o número de cortes ou a extensão dos caminhos.')
  return args
}

async function validateOutput(temporaryOutput, plan, totalFrames, settings) {
  const probe = await probeCore(temporaryOutput, settings)
  const duration = totalFrames / plan.fps
  const tolerance = Math.max(0.09, 1 / plan.fps)
  const checks = {
    width: probe.width === plan.width,
    height: probe.height === plan.height,
    fps: positiveNumber(probe.fps) && Math.abs(probe.fps - plan.fps) < 0.01,
    frameCount: probe.videoFrameCount === totalFrames,
    videoDuration: Math.abs(probe.durationSeconds - duration) <= tolerance,
    audioDuration: probe.hasAudio && positiveNumber(probe.audioDurationSeconds) &&
      Math.abs(probe.audioDurationSeconds - duration) <= tolerance &&
      Math.abs(probe.audioStartSeconds ?? Infinity) <= tolerance,
    videoCodec: probe.videoCodec === 'h264',
    audioCodec: probe.audioCodec === 'aac',
  }
  const failures = Object.keys(checks).filter(key => !checks[key])
  if (failures.length) throw error(`MP4 reprovado na validação técnica: ${failures.join(', ')}.`)
  // Decode BOTH streams, fail on decoder errors and count actual decoded video frames.
  const { stdout } = await run(settings.ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-xerror',
    '-err_detect', 'explode', '-protocol_whitelist', 'file', '-format_whitelist', formatWhitelist,
    '-threads', '2', '-i', temporaryOutput, '-map', '0:v:0', '-map', '0:a:0',
    '-progress', 'pipe:1', '-stats_period', '10', '-nostats', '-f', 'null', '-',
  ], settings)
  const matches = [...stdout.matchAll(/^frame=\s*(\d+)\s*$/gm)]
  const decodedFrames = Number(matches.at(-1)?.[1])
  checks.fullDecode = stdout.includes('progress=end') && decodedFrames === totalFrames
  if (!checks.fullDecode) throw error('MP4 reprovado na decodificação integral ou na contagem real de quadros.')
  return { probe, qa: { ok: true, checks, decodedFrames, expectedFrames: totalFrames, durationSeconds: duration } }
}

async function sha256File(filePath, signal) {
  const hash = createHash('sha256')
  const stream = createReadStream(filePath, { signal })
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest('hex')
}

/**
 * Local, non-destructive cuts-only render. Each cut uses target-fps source coordinates and [startFrame,endFrame).
 * Each segment's video and actual linked audio are read from the same input seek; absent audio is padded with silence.
 * No browser, timeline or AI-generated shell/filter code. Destination is published only after technical validation.
 */
export async function renderCutSequence(plan, options = {}) {
  const { paths, totalFrames, fit } = validatePlan(plan)
  const deadline = deadlineFor(options.timeoutMs, 300_000)
  const root = await authorizedRoot(options.allowedRoot)
  const settings = { root, ...tools(options), signal: options.signal, deadline }
  const output = await authorizedOutput(plan.outputPath, root)
  const sources = new Map()
  const uniqueSourcePaths = new Set()
  let sourceBytes = 0
  for (const id of new Set(plan.cuts.map(cut => cut.assetId))) {
    const probe = await probeCore(paths.get(id), settings)
    if (!uniqueSourcePaths.has(probe.path)) sourceBytes += probe.sizeBytes
    uniqueSourcePaths.add(probe.path)
    if (sourceBytes > MAX_SOURCE_BYTES) throw error('O tamanho total das mídias excede o limite de 8 GiB.')
    sources.set(id, probe)
  }
  for (const cut of plan.cuts) {
    const probe = sources.get(cut.assetId)
    // Tiny numeric tolerance only; do not fabricate video frames beyond source end.
    if (cut.endFrame / plan.fps > probe.durationSeconds + 0.001) throw error('Corte ultrapassa a duração da mídia original.')
  }
  abortIfNeeded(options.signal)
  const directory = await mkdtemp(path.join(path.dirname(output), '.editup-render-'))
  try {
    const tempOutput = path.join(directory, 'validated.mp4')
    await run(settings.ffmpeg, buildRenderArgs(plan, sources, fit, tempOutput), settings)
    const { probe, qa } = await validateOutput(tempOutput, plan, totalFrames, settings)
    const sha256 = await sha256File(tempOutput, options.signal)
    abortIfNeeded(options.signal)
    if (Date.now() > deadline) throw error('Prazo de processamento de mídia esgotado.')
    // Same filesystem hard-link publishes the validated inode atomically without replacing an existing file.
    // Unsupported filesystems fail closed; originals and any preexisting output remain intact.
    await link(tempOutput, output)
    return { outputPath: output, durationFrames: totalFrames, sha256, probe: { ...probe, path: output }, qa }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
