import type { Clip, Track } from './types'
import type { MediaAsset } from './store'

export async function exportStudio(input: {aspect:string; fps:number; clips:Clip[]; tracks:Track[]; media:MediaAsset[]; name:string}) {
  const {aspect,clips,tracks,media,name} = input
  if (!['16:9','9:16','1:1'].includes(aspect)) throw Error('Escolha 16:9, 9:16 ou 1:1 para exportar MP4.')
  const visible = clips.filter(c => !tracks.find(t => t.id === c.trackId)?.hidden)
  const videos = visible.filter(c => c.kind === 'video').sort((a,b) => a.start-b.start)
  if (!videos.length) throw Error('Adicione um vídeo à timeline antes de exportar.')
  if (visible.some(c => !['video','audio'].includes(c.kind))) throw Error('O render MP4 atual ainda não compõe as faixas de motion, efeitos ou legendas. Oculte essas faixas para exportar os cortes de vídeo.')
  let cursor = 0
  const legacyClips = videos.map(c => {
    if (!c.mediaId || !media.some(a => a.id === c.mediaId && a.kind === 'video')) throw Error('Um clipe de vídeo não possui mídia original.')
    const start = Math.round(c.start*30), length = Math.round(c.duration*30)
    if (start !== cursor) throw Error('O render MP4 atual requer vídeos contínuos em uma única faixa, sem lacunas ou sobreposição.')
    cursor += length
    return {id:c.id,track:'video',assetId:c.mediaId,start,sourceIn:Math.round(c.offset*30),length,name:c.name,
      props:{fit:'cover',cropX:50-c.props.x/2,cropY:50-c.props.y/2,volume:Math.max(0,Math.min(100,100*Math.pow(10,(clips.find(a => a.kind === 'audio' && a.mediaId === c.mediaId && a.start === c.start)?.props.volume ?? c.props.volume)/20)))}}
  })
  const project={id:'studio-export',name,aspect,fps:30,mediaFit:'cover',tracks:[{id:'video',name:'Vídeo',type:'video'}],clips:legacyClips}
  const form=new FormData()
  form.set('project',JSON.stringify(project))
  for (const asset of media.filter(a => videos.some(c => c.mediaId === a.id))) form.set(asset.id, asset.file)
  const response=await fetch('/api/export',{method:'POST',body:form})
  if (!response.ok) throw Error((await response.json().catch(()=>({}))).error || 'Falha ao exportar MP4.')
  const blob=await response.blob(),url=URL.createObjectURL(blob)
  const anchor=document.createElement('a');anchor.href=url;anchor.download=`${name.replace(/[^\p{L}\p{N}_-]+/gu,'_') || 'editup'}.mp4`;anchor.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
