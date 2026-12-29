import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {z} from 'zod'
import {FPS} from '../timeline.mjs'
import {readTemplate} from '../templates/registry.mjs'
import {validate as validateComposition} from '../composition/sandbox.mjs'

const MAX_BYTES = Number(process.env.EDITUP_MAX_UPLOAD_BYTES || 150 * 1024 * 1024)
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
  name: z.string().max(120), width: z.number().int().min(240).max(4096), height: z.number().int().min(240).max(4096), fps: z.number().int().min(1).max(60),
  durationInFrames: z.number().int().positive().max(MAX_SECONDS * FPS),
  clips: z.array(clipSchema).min(1).max(500),
  tracks: z.array(z.object({id: z.string().min(1).max(80), kind: z.string().max(40), hidden: z.boolean(), muted: z.boolean(), solo: z.boolean()}).passthrough()).min(1).max(40),
  media: z.array(z.object({id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/), kind: z.enum(['video', 'audio', 'image']), name: z.string().max(200), hasAudio: z.boolean()}).passthrough()).max(100),
}).strict()

function extensionFor(file) {
  const ext = path.extname(file.name).toLowerCase()
  if (!allowedExtensions.has(ext)) throw new Error(`Formato de mídia não suportado: ${ext || 'desconhecido'}.`)
  return ext
}

export async function renderStudioWithRemotion(formData) {
  const raw = formData.get('project')
  if (typeof raw !== 'string' || raw.length > 512_000) throw new Error('Projeto de exportação inválido ou grande demais.')
  const project = projectSchema.parse(JSON.parse(raw))
  if (project.fps !== FPS) throw new Error(`A composição deve usar ${FPS} fps para manter os cortes alinhados.`)
  if (project.width * project.height > 25_000_000) throw new Error('A resolução excede o limite de exportação.')
  const trackIds = new Set(project.tracks.map(track => track.id))
  const mediaIds = new Set(project.media.map(asset => asset.id))
  for (const clip of project.clips) {
    if (!trackIds.has(clip.trackId) || clip.start + clip.duration > project.durationInFrames / FPS + 1 / FPS) throw new Error('Um clipe excede a duração ou aponta para uma faixa inexistente.')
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
    const composition = await selectComposition({serveUrl, id: 'EditUp', inputProps})
    const outputPath = path.join(directory, 'editup.mp4')
    await renderMedia({composition, serveUrl, inputProps, codec: 'h264', outputLocation: outputPath, concurrency: 2, timeoutInMilliseconds: 300000, logLevel: 'error'})
    return await readFile(outputPath)
  } finally {
    await rm(directory, {recursive: true, force: true})
  }
}
