import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {z} from 'zod'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {ffprobePath, ffmpegPath} from '../ffmpeg-tools.mjs'
import {readTemplate} from '../templates/registry.mjs'
import {validate as validateComposition} from '../composition/sandbox.mjs'
import {reviewRenderedVideo} from '../autoedit/rendered-review.mjs'

const run = promisify(execFile)
const MAX_BYTES = Number(process.env.EDITUP_MAX_UPLOAD_BYTES || 150 * 1024 * 1024)

function frameRateOf(stream) {
  const [numerator, denominator] = String(stream.avg_frame_rate ?? '').split('/').map(Number)
  return Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0 ? numerator / denominator : NaN
}

export function validateRenderedStreams(project, streams) {
  const video = streams.find(stream => stream.codec_type === 'video')
  if (!video || video.width !== project.width || video.height !== project.height ||
      Number(video.nb_frames) !== project.durationInFrames || Math.abs(frameRateOf(video) - project.fps) > 0.01) {
    throw Error('O MP4 diverge da resolução, taxa de quadros ou duração planejada.')
  }

  const audibleTrack = clip => {
    const track = project.tracks.find(item => item.id === clip.trackId)
    return track && !track.hidden && !track.muted && clip.kind === 'audio'
  }
  const audio = streams.find(stream => stream.codec_type === 'audio')
  if (project.clips.some(audibleTrack) && !audio) throw Error('A faixa de áudio esperada está ausente no MP4.')
  const audibleEnd = Math.max(0, ...project.clips.filter(audibleTrack).map(clip => clip.start + clip.duration))
  const audioEnd = audio ? Number(audio.start_time || 0) + Number(audio.duration) : 0
  const expectedLength = project.durationInFrames / project.fps
  const tolerance = Math.max(0.1, 2 / project.fps)
  if (audio && (!Number.isFinite(audioEnd) || audioEnd < audibleEnd - tolerance || audioEnd > expectedLength + tolerance)) {
    throw Error('A duração do áudio exportado diverge do vídeo.')
  }
}
const MAX_SECONDS = Number(process.env.EDITUP_MAX_RENDER_SECONDS || 600)
const allowedExtensions = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.png', '.jpg', '.jpeg', '.webp'])
const clipSchema = z.object({
  id: z.string().min(1).max(80), trackId: z.string().min(1).max(80), name: z.string().max(200),
  kind: z.enum(['video', 'audio', 'subtitle', 'motion', 'effect']),
  start: z.number().finite().nonnegative(), duration: z.number().finite().positive(), offset: z.number().finite().nonnegative(),
  mediaId: z.string().max(80).optional(), linkId: z.string().max(80).optional(), text: z.string().max(10000).optional(),
  code: z.string().max(60000).optional(), templateId: z.string().max(80).optional(), params: z.record(z.string(), z.unknown()).optional(),
  transitionIn: z.string().max(80).optional(), props: z.record(z.string(), z.unknown()), keyframes: z.array(z.record(z.string(), z.unknown())).max(500),
}).passthrough()
const projectSchema = z.object({
  targetLufs:z.number().min(-24).max(-9).optional(), name: z.string().max(120), width: z.number().int().min(240).max(4096), height: z.number().int().min(240).max(4096), fps: z.number().int().min(1).max(60),
  durationInFrames: z.number().int().positive().max(MAX_SECONDS * 60),
  clips: z.array(clipSchema).min(1).max(500),
  tracks: z.array(z.object({id: z.string().min(1).max(80), kind: z.string().max(40), hidden: z.boolean(), muted: z.boolean(), solo: z.boolean()}).passthrough()).min(1).max(40),
  media: z.array(z.object({id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/), kind: z.enum(['video', 'audio', 'image']), name: z.string().max(200), hasAudio: z.boolean()}).passthrough()).max(100),
}).strict()

function extensionFor(file) {
  const ext = path.extname(file.name).toLowerCase()
  if (!allowedExtensions.has(ext)) throw new Error(`Formato de mídia não suportado: ${ext || 'desconhecido'}.`)
  return ext
}

async function renderStudioWithRemotionCore(formData, includeVisualReview) {
  const raw = formData.get('project')
  if (typeof raw !== 'string' || raw.length > 512_000) throw new Error('Projeto de exportação inválido ou grande demais.')
  const project = projectSchema.parse(JSON.parse(raw))
  if (project.durationInFrames / project.fps > MAX_SECONDS) throw new Error("A duração excede o limite de exportação.")
  if (project.width * project.height > 25_000_000) throw new Error('A resolução excede o limite de exportação.')
  const trackIds = new Set(project.tracks.map(track => track.id))
  const mediaIds = new Set(project.media.map(asset => asset.id))
  for (const clip of project.clips) {
    if (!trackIds.has(clip.trackId) || clip.start + clip.duration > (project.durationInFrames + 1) / project.fps) throw new Error('Um clipe excede a duração ou aponta para uma faixa inexistente.')
    if (clip.mediaId && !mediaIds.has(clip.mediaId)) throw new Error('Um clipe aponta para uma mídia inexistente.')
    if (clip.code) {
      if (!clip.templateId) throw new Error('Composições personalizadas sem modelo verificado não podem ser exportadas.')
      const template = await readTemplate(clip.templateId)
      if (template.code !== clip.code) throw new Error(`O código do motion ${clip.name} não corresponde ao modelo validado.`)
      const report = validateComposition({code: clip.code, params: clip.params ?? {}, duration: clip.duration})
      if (!report.ok) throw new Error(`O motion ${clip.name} não passou na validação de renderização.`)
    }
  }
  if (project.clips.some(clip => clip.mediaId) && !project.media.length) throw new Error('As mídias de origem estão ausentes.')

  const directory = await mkdtemp(path.join(os.tmpdir(), 'editup-remotion-'))
  try {
    const publicDir = path.join(directory, 'public')
    const mediaDir = path.join(publicDir, 'media')
    await mkdir(mediaDir, {recursive: true})
    const uploads = new Map()
    let totalBytes = 0
    for (const [index, asset] of project.media.entries()) {
      if (!project.clips.some(clip => clip.mediaId === asset.id)) continue
      const file = formData.get(asset.id)
      if (!(file instanceof File) || !file.size) throw new Error(`A mídia ${asset.name} não foi enviada para exportação.`)
      totalBytes += file.size
      if (totalBytes > MAX_BYTES) throw new Error('O tamanho total das mídias excede o limite local configurado.')
      const extension = extensionFor(file)
      const relativePath = `media/${String(index).padStart(3, '0')}${extension}`
      await writeFile(path.join(publicDir, relativePath), Buffer.from(await file.arrayBuffer()))
      uploads.set(asset.id, {...asset, src: relativePath})
    }

    const inputProps = {
      clips: project.clips,
      tracks: project.tracks,
      media: [...uploads.values()],
      width: project.width,
      height: project.height,
      staticAssets: true,
      metadata: {width: project.width, height: project.height, fps: project.fps, durationInFrames: project.durationInFrames},
    }
    const [{bundle}, {renderMedia, selectComposition}] = await Promise.all([import('@remotion/bundler'), import('@remotion/renderer')])
    const serveUrl = await bundle({entryPoint: path.join(process.cwd(), 'remotion/entry.tsx'), outDir: path.join(directory, 'bundle'), publicDir, enableCaching: false})
    const browserExecutable = process.env.EDITUP_CHROMIUM_PATH || undefined
    const composition = await selectComposition({browserExecutable, serveUrl, id: 'EditUp', inputProps})
    let outputPath = path.join(directory, 'editup.mp4')
    await renderMedia({browserExecutable, composition, serveUrl, inputProps, codec: 'h264', outputLocation: outputPath, concurrency: 2, timeoutInMilliseconds: 300000, logLevel: 'error'})
    const probe = await run(ffprobePath, ['-v','error','-show_streams','-of','json',outputPath])
    validateRenderedStreams(project, JSON.parse(probe.stdout).streams)
    const audio = JSON.parse(probe.stdout).streams.find(stream => stream.codec_type === 'audio')
    if (audio && project.targetLufs != null) {
      const mixedPath = path.join(directory, 'mix.mp4')
      await run(ffmpegPath, ['-v','error','-i',outputPath,'-map','0:v:0','-map','0:a:0','-c:v','copy',
        '-af',`loudnorm=I=${project.targetLufs}:TP=-1.5:LRA=11`,'-ar','48000','-c:a','aac','-b:a','192k','-movflags','+faststart',mixedPath], {timeout:120000})
      outputPath = mixedPath
    }
    const finalProbe = await run(ffprobePath, ['-v','error','-show_streams','-of','json',outputPath])
    validateRenderedStreams(project, JSON.parse(finalProbe.stdout).streams)
    await run(ffmpegPath, ['-v','error','-xerror','-i',outputPath,'-f','null','-'], {timeout:120000})
    const videoBuffer = await readFile(outputPath)
    const visualReview = includeVisualReview ? await reviewRenderedVideo(outputPath, project) : undefined
    return {video:videoBuffer,visualReview}
  } finally {
    await rm(directory, {recursive: true, force: true})
  }
}

export async function renderStudioWithRemotion(formData) {
  return (await renderStudioWithRemotionCore(formData, false)).video
}

export async function renderStudioWithRemotionAndReview(formData) {
  return renderStudioWithRemotionCore(formData, true)
}
