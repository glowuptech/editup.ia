import {makeProps} from '../engine/defaults.mjs'
import {validateManifest,TIMEBASE} from './manifest.mjs'

/** One-way, after render: browser-ready clip data, no URLs or File handles. */
export function projectTimeline(manifest, observations){
  const m=validateManifest(manifest), seen=new Map(observations.map(o=>[o.id,o]))
  const tracks=[{id:'ai-video',name:'Vídeo',short:'V',kind:'video',locked:false,hidden:false,muted:false,solo:false},
    {id:'ai-audio',name:'Áudio',short:'A',kind:'audio',locked:false,hidden:false,muted:false,solo:false}]
  const clips=[]; let cursor=0
  for(const cut of m.cuts){
    const asset=m.assets.find(a=>a.id===cut.assetId), obs=seen.get(asset.id)
    if(!obs || typeof obs.hasAudio!=='boolean')throw new Error('Faltam observações de mídia')
    const duration=(cut.outTick-cut.inTick)/TIMEBASE, start=cursor/TIMEBASE, offset=cut.inTick/TIMEBASE
    const common={name:asset.path.split('/').at(-1),start,duration,offset,mediaId:asset.id,keyframes:[],props:makeProps()}
    const linkId=obs.hasAudio?'link-'+cut.id:undefined
    clips.push({...common,id:'v-'+cut.id,trackId:'ai-video',kind:'video',...(linkId?{linkId}:{})})
    if(linkId)clips.push({...common,props:makeProps(),keyframes:[],id:'a-'+cut.id,trackId:'ai-audio',kind:'audio',linkId})
    cursor+=cut.outTick-cut.inTick
  }
  return {projectId:m.projectId,revision:m.revision,format:m.format,durationTicks:cursor,tracks,clips,markers:[],
    assets:m.assets.map(a=>({...a,hasAudio:seen.get(a.id)?.hasAudio,duration:seen.get(a.id)?.durationSeconds,sha256:seen.get(a.id)?.sha256})),
    requiresMediaRelink:true}
}

/** In/out trim corrections are immutable new manifest revisions; not a general timeline serializer. */
export function reviseCuts(manifest, {expectedRevision,cuts}){
  const m=validateManifest(manifest)
  if(m.revision!==expectedRevision)throw new Error('Conflito de revisão')
  return validateManifest({...m,revision:m.revision+1,cuts})
}
