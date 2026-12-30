import type { Clip, Track } from './types'
import type { MediaAsset } from './store'

export type VisualReviewReport = {status:'reviewed'|'partial'|'unavailable'|'skipped';reviewedFrames:number;issues:Array<{at:number;overlayId:string|null;category:string;message:string;confidence:number;suggestedPosition:string|null}>;fixes:Array<{clipId:string;safePosition:'upper'|'lower'|'left'|'right'|'center';message:string}>;limitations:string[]}

export async function exportStudio(input: {aspect:string; fps:number; width:number; height:number; clips:Clip[]; tracks:Track[]; media:MediaAsset[]; name:string}, signal?: AbortSignal, targetLufs?: number, reviewVisuals = false, deferDownloadForFixes = false): Promise<VisualReviewReport|undefined> {
  const {aspect,fps,width,height,clips,tracks,media,name} = input
  if (!['16:9','9:16','1:1','4:5','21:9','custom'].includes(aspect)) throw Error('Escolha uma proporção válida para exportar o MP4.')
  if (!Number.isInteger(fps) || fps < 1 || fps > 60 || !Number.isInteger(width) || !Number.isInteger(height)) throw Error('Resolução ou taxa de quadros inválida.')
  const visible = clips.filter(c => !tracks.find(t => t.id === c.trackId)?.hidden)
  if (!visible.length) throw Error('Adicione ao menos um clipe visível à timeline antes de exportar.')
  const durationInFrames = Math.ceil(Math.max(...visible.map(c => c.start + c.duration)) * fps)
  if (durationInFrames <= 0) throw Error('A duração da timeline é inválida.')
  const mediaIds = new Set(visible.map(c => c.mediaId).filter((id): id is string => !!id))
  const usedMedia = media.filter(asset => mediaIds.has(asset.id))
  const project = {
    name, targetLufs, width, height, fps, durationInFrames,
    clips: visible,
    tracks,
    media: usedMedia.map(({id,kind,name,hasAudio}) => ({id,kind,name,hasAudio})),
  }
  const form = new FormData()
  form.set('engine', 'remotion')
  form.set('visualReview', reviewVisuals ? '1' : '0')
  form.set('project', JSON.stringify(project))
  for (const asset of usedMedia) form.set(asset.id, asset.file)
  const response=await fetch('/api/export',{method:'POST',body:form,signal})
  if (!response.ok) throw Error((await response.json().catch(()=>({}))).error || 'Falha ao exportar MP4.')
  const encoded=response.headers.get('X-EditUp-Visual-Review')
  let visualReview: VisualReviewReport|undefined
  if (encoded) {
    try {
      const base64=encoded.replace(/-/g,'+').replace(/_/g,'/')
      const binary=atob(base64.padEnd(Math.ceil(base64.length/4)*4,'='))
      visualReview=JSON.parse(new TextDecoder().decode(Uint8Array.from(binary,char=>char.charCodeAt(0)))) as VisualReviewReport
    } catch { visualReview={status:'unavailable',reviewedFrames:0,issues:[],fixes:[],limitations:['O relatório de revisão visual não pôde ser interpretado no navegador.']} }
  }
  if (!(deferDownloadForFixes && visualReview?.fixes.length)) {
    const blob=await response.blob(),url=URL.createObjectURL(blob)
    const anchor=document.createElement('a');anchor.href=url;anchor.download=`${name.replace(/[^\p{L}\p{N}_-]+/gu,'_') || 'editup'}.mp4`;anchor.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  } else {
    await response.body?.cancel()
  }
  return visualReview
}
