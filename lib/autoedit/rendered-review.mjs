import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import path from 'node:path'
import {readFile} from 'node:fs/promises'
import {z} from 'zod'
import {ffmpegPath} from '../ffmpeg-tools.mjs'
import {createResponse, textModel} from '../openai/responses.mjs'
import {requireServerKey} from '../openai/key.mjs'
import {skillGuidance} from './skill-guidance.mjs'
import {TEXT_EFFECT_IDS} from '../editup/text-effects.mjs'

const run = promisify(execFile)
const outputSchema = z.object({samples:z.array(z.object({sampleId:z.string(),findings:z.array(z.object({
  overlayId:z.string().nullable(),category:z.enum(['face_overlap','subject_overlap','text_clipped','low_legibility','framing']),
  confidence:z.number().min(0).max(1),description:z.string().max(220),safePosition:z.enum(['upper','lower','left','right','center']).nullable(),
})).max(8)})).max(12)})
const round = value => Math.round(value * 100) / 100

export function reviewSampleTimes(duration, clips, limit = 12) {
  const overlayStarts = clips.filter(clip => clip.overlay).map(clip => clip.start + clip.duration / 2)
  const uniform = Array.from({length: Math.min(5, limit)}, (_, index) => duration * (index + 0.5) / Math.min(5, limit))
  const points = [...new Set([...overlayStarts, ...uniform].map(round))].filter(time => time >= 0 && time < duration).sort((a,b) => a-b)
  if (points.length <= limit) return points
  return Array.from({length:limit},(_,index)=>points[Math.floor(index * points.length / limit)])
}

export function resolveVisualReview(samples, result) {
  if (!samples.length) return {status:'unavailable',reviewedFrames:0,issues:[],fixes:[],limitations:['Nenhum quadro válido do MP4 foi amostrado; a revisão visual não foi executada.']}
  const sampleById = new Map(samples.map(sample => [sample.id, sample]))
  const seen = new Set()
  const findings = []
  for (const sample of result.samples ?? []) {
    const evidence = sampleById.get(sample.sampleId)
    if (!evidence || seen.has(sample.sampleId)) continue
    seen.add(sample.sampleId)
    for (const finding of sample.findings ?? []) {
      if (finding.confidence < 0.6) continue
      if (finding.overlayId && !evidence.overlays.some(overlay => overlay.id === finding.overlayId)) continue
      findings.push({at:evidence.at,overlayId:finding.overlayId,category:finding.category,
        message:finding.description.trim(),confidence:finding.confidence,suggestedPosition:finding.safePosition})
    }
  }
  const grouped = new Map()
  for (const finding of findings) {
    if (!finding.overlayId || !finding.suggestedPosition || finding.confidence < 0.75) continue
    const key = `${finding.overlayId}:${finding.suggestedPosition}`
    const group = grouped.get(key) ?? new Map()
    const previous = group.get(round(finding.at))
    if (!previous || finding.confidence > previous.confidence) group.set(round(finding.at), finding)
    grouped.set(key, group)
  }
  const fixes = []
  for (const [key, evidence] of grouped) {
    const [clipId,safePosition] = key.split(':')
    const sameOverlay = findings.filter(item => item.overlayId === clipId && item.suggestedPosition)
    const choices = new Set(sameOverlay.map(item => item.suggestedPosition))
    const strongFaceEvidence = [...evidence.values()].some(item => ['face_overlap','subject_overlap'].includes(item.category) && item.confidence >= 0.88)
    if (choices.size === 1 && (strongFaceEvidence || evidence.size >= 2)) {
      fixes.push({clipId,safePosition,message:`Reposicionar ${clipId} para ${safePosition}; conflito confirmado em ${evidence.size} amostra(s).`})
    }
  }
  const complete = seen.size === samples.length
  return {status:complete?'reviewed':'partial',reviewedFrames:seen.size,issues:findings.slice(0,12),fixes:complete?fixes.slice(0,8):[],limitations:complete?[]:[`A IA não devolveu análise para ${samples.length-seen.size} quadro(s); correções automáticas foram desativadas.`]}
}

function overlayText(clip) {
  const params = clip.params ?? {}
  if (typeof params.text === 'string') return params.text.slice(0,160)
  if (Array.isArray(params.blocks)) return params.blocks.map(block => `${block.small ?? ''} ${block.large ?? ''}`).join(' ').slice(0,160)
  return String(clip.text ?? clip.name ?? clip.templateId ?? '').slice(0,160)
}

export async function reviewRenderedVideo(filePath, project) {
  const tracks = new Map(project.tracks.map(track => [track.id,track]))
  const movableTemplates = new Set(['caption','kinetic-caption','stat-counter','lower-third','cta-banner','title-card'])
  const overlays = project.clips.filter(clip => clip.kind === 'motion' && !clip.code
    && (TEXT_EFFECT_IDS.includes(clip.templateId) || movableTemplates.has(clip.templateId))
    && !tracks.get(clip.trackId)?.hidden)
    .map(clip => ({id:clip.id,start:clip.start,duration:clip.duration,overlay:true,
      name:String(clip.name ?? '').slice(0,100),templateId:String(clip.templateId ?? '').slice(0,80),text:overlayText(clip)}))
  const duration = project.durationInFrames / project.fps
  const times = reviewSampleTimes(duration, overlays)
  const dir = path.dirname(filePath)
  try {
    const samples = []
    for (const [index,at] of times.entries()) {
      const output = path.join(dir,`review-${String(index).padStart(2,'0')}.jpg`)
      await run(ffmpegPath,['-y','-v','error','-ss',String(at),'-i',filePath,'-frames:v','1','-vf','scale=448:-2','-q:v','5',output],{timeout:20000,maxBuffer:1024*1024})
      const active = overlays.filter(clip => at >= clip.start && at < clip.start + clip.duration)
      const image = await readFile(output)
      samples.push({id:`frame-${index}`,at,overlays:active.map(({id,name,templateId,text})=>({id,name,templateId,text})),image:`data:image/jpeg;base64,${image.toString('base64')}`})
    }
    const content = samples.flatMap(sample => [{type:'input_text',text:JSON.stringify({sampleId:sample.id,seconds:sample.at,activeOverlays:sample.overlays})},
      {type:'input_image',image_url:sample.image,detail:'low'}])
    const guidance = await skillGuidance(['rendered-video-review','visual-safe-zones'])
    const response = await createResponse({key:requireServerKey(),model:textModel(),input:[{role:'user',content}],schema:z.toJSONSchema(outputSchema),
      schemaName:'revisao_visual_render',instructions:`${guidance}\n\nInspecione cada quadro renderizado comparando imagem real, tempo e activeOverlays. Devolva todos os sampleId recebidos. Sinalize somente problemas claramente visíveis: texto ou motion cobrindo face/assunto, texto fora do quadro ou dificuldade clara de leitura. Use overlayId apenas de activeOverlays daquele instante; para problema geral sem elemento específico use null. Sugira safePosition apenas se uma alternativa parecer livre. Confiança deve refletir a evidência; sem problema, findings vazio. Não conclua que o restante do vídeo está validado.`,
      maxOutputTokens:3500,timeoutMs:60000,retries:0,label:'autoedit-render-review'})
    return resolveVisualReview(samples,response.value)
  } catch {
    return {status:'unavailable',reviewedFrames:0,issues:[],fixes:[],limitations:['A revisão visual automática não pôde analisar os quadros renderizados; a validação de codec, duração e decodificação continuou sendo executada.']}
  }
}
