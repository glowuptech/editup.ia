import {FPS,applyOperation,end,uid,trackOf,getProps} from './timeline.mjs'
import {addSubtitles} from './subtitles.mjs'

export function speechClips(project,assets,track) {
  const sources=new Map(assets.map(asset=>[asset.id,asset]))
  const clips=project.clips.filter(clip=>{
    const lane=trackOf(project,clip.track)
    const asset=sources.get(clip.assetId)
    return asset?.file && (track ? clip.track===track : !lane?.mute && getProps(clip).volume>0) &&
      (lane?.type==='audio' || (lane?.type==='video' && asset.kind==='video' && !clip.audioSeparated && asset.hasAudio!==false))
  }).sort((a,b)=>a.start-b.start)
  if (!clips.length) throw Error('Adicione um vídeo ou áudio com fala à timeline.')
  if (clips.some((clip,index)=>index>0&&clip.start<end(clips[index-1]))) {
    throw Error('Há áudios sobrepostos. Selecione a faixa de voz para analisar.')
  }
  if (clips.length>40 || clips.reduce((sum,clip)=>sum+clip.length,0)>600*FPS) {
    throw Error('Esta etapa suporta até 40 clipes e 10 minutos de áudio por análise.')
  }
  return clips.map(clip=>({clip,asset:sources.get(clip.assetId)}))
}

export function sanitizeTakes(suggestions,segments) {
  const byId=new Map(segments.map(item=>[item.id,item]))
  const candidates=new Set(suggestions.map(item=>item.id))
  const seen=new Set()
  return suggestions.flatMap(item=>{
    const clip=byId.get(item.id)
    const keep=byId.get(item.keepId)
    if (!clip || !keep || item.id===item.keepId || candidates.has(item.keepId) || seen.has(item.id) ||
      clip.start<keep.end && keep.start<clip.end ||
      segments.some(other=>other.id!==item.id && other.start<clip.end && clip.start<other.end)) return []
    seen.add(item.id)
    return [{start:clip.start,end:clip.end,reason:item.reason,text:clip.text,keepText:keep.text}]
  })
}

export function normalizeCuts(cuts) {
  const sorted=[...cuts].sort((a,b)=>a.start-b.start)
  const output=[]
  for (const cut of sorted) {
    if (!Number.isSafeInteger(cut.start)||!Number.isSafeInteger(cut.end)||cut.start<0||cut.end<=cut.start) throw Error('Intervalo de corte inválido.')
    const previous=output.at(-1)
    if (previous && cut.start<=previous.end) previous.end=Math.max(previous.end,cut.end)
    else output.push({start:cut.start,end:cut.end})
  }
  return output
}

export function rippleTime(frame,cuts) {
  return frame-cuts.reduce((removed,cut)=>removed+Math.max(0,Math.min(frame,cut.end)-cut.start),0)
}

function retained(start,finish,cuts) {
  const parts=[]
  let cursor=start
  for (const cut of cuts) {
    if (cut.end<=cursor) continue
    if (cut.start>=finish) break
    if (cut.start>cursor) parts.push([cursor,cut.start])
    cursor=Math.max(cursor,cut.end)
  }
  if (cursor<finish) parts.push([cursor,finish])
  return parts
}

export function assembleSpeechEdit(project,{cuts=[],segments=[],aspect}) {
  const ranges=normalizeCuts(cuts)
  const linkIds=new Map()
  const clips=project.clips.flatMap(clip=>{
    const pieces=retained(clip.start,end(clip),ranges)
    if (pieces.length===1 && pieces[0][0]===clip.start && pieces[0][1]===end(clip) &&
      rippleTime(clip.start,ranges)===clip.start) return [clip]
    if (trackOf(project,clip.track)?.lock) throw Error('Desbloqueie as faixas afetadas para aplicar os cortes.')
    return pieces.map(([start,finish],index)=>{
      let linkId=clip.linkId
      if (linkId && index>0) {
        const key=linkId+':'+start
        if (!linkIds.has(key)) linkIds.set(key,uid())
        linkId=linkIds.get(key)
      }
      return {...clip,id:index===0?clip.id:uid(),linkId,start:rippleTime(start,ranges),
        sourceIn:clip.sourceIn+start-clip.start,length:finish-start}
    })
  })
  if (ranges.length&&!clips.some(clip=>['video','audio'].includes(trackOf(project,clip.track)?.type))) {
    throw Error('A montagem precisa preservar ao menos um trecho de mídia.')
  }
  if (clips.length>20000) throw Error('O projeto comporta até 20.000 clipes.')
  let next={...project,clips}
  if (aspect) next=applyOperation(next,{type:'aspect',value:aspect})
  let last=0
  const cues=segments.flatMap(segment=>{
    if (ranges.some(cut=>cut.start<=segment.start&&cut.end>=segment.end)) return []
    const start=Math.max(last,rippleTime(segment.start,ranges))
    const finish=rippleTime(segment.end,ranges)
    if (finish<=start) return []
    last=finish
    return [{start,length:finish-start,text:segment.text}]
  })
  if (cues.length) next=addSubtitles(next,cues)
  return next
}
