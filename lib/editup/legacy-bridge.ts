import { type Clip, type Track, makeProps } from './types'
import type { MediaAsset } from './store'
import { legacyVolumeFromDecibels } from '../speech-edit.mjs'
const f = (sec:number) => Math.round(sec*30)

export function toLegacy({name,aspect,clips,tracks}: {name:string;aspect:string;clips:Clip[];tracks:Track[]}) {
  return { id:'editup-bridge', name, aspect, fps:30,
    tracks:tracks.map(t=>({id:t.id,name:t.name,type:t.kind==='subtitle'?'caption':t.kind,lock:t.locked,mute:t.muted||t.hidden,color:'#a99bf5'})),
    clips:clips.map(c=>({id:c.id,track:c.trackId,assetId:c.mediaId??null,start:f(c.start),sourceIn:f(c.offset),length:f(c.duration),name:c.name,
      audioSeparated:c.kind==='video' && clips.some(a=>a.kind==='audio'&&a.mediaId===c.mediaId&&a.start===c.start&&a.duration===c.duration),
      props:{text:c.text??'',volume:legacyVolumeFromDecibels(c.props.volume),color:c.props.color,scale:c.props.scale,opacity:c.props.opacity}})) }
}
export function fromLegacy(legacy: {clips: Array<Record<string,any>>}, old: Clip[]): Clip[] {
  const prior=new Map(old.map(c=>[c.id,c]))
  return legacy.clips.map(c=>{
    const oldClip=prior.get(c.id)
    const trackId=c.track as string
    const kind=oldClip?.kind ?? (trackId==='s1'?'subtitle':'motion')
    return {...oldClip,id:c.id,trackId,kind,name:c.name,start:c.start/30,offset:c.sourceIn/30,duration:c.length/30,
      mediaId:c.assetId??oldClip?.mediaId,text:c.props?.text??oldClip?.text,keyframes:oldClip?.keyframes??[],props:oldClip?.props??makeProps() } as Clip
  })
}
export function legacyAssets(media: MediaAsset[]) {return media.map(({url,...asset})=>asset)}
