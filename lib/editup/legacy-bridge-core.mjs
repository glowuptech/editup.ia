import {legacyVolumeFromDecibels} from '../speech-edit.mjs'

const frame=seconds=>Math.round(seconds*30)

export function toLegacy({name,aspect,clips,tracks}) {
  return {id:'editup-bridge',name,aspect,fps:30,
    tracks:tracks.map(track=>({id:track.id,name:track.name,type:track.kind==='subtitle'?'caption':track.kind,lock:track.locked,mute:track.muted||track.hidden,color:'#a99bf5'})),
    clips:clips.map(clip=>({id:clip.id,track:clip.trackId,assetId:clip.mediaId??null,start:frame(clip.start),sourceIn:frame(clip.offset),length:frame(clip.duration),name:clip.name,
      audioSeparated:clip.kind==='video'&&clips.some(audio=>audio.kind==='audio'&&audio.mediaId===clip.mediaId&&audio.start===clip.start&&audio.duration===clip.duration),
      props:{text:clip.text??'',volume:legacyVolumeFromDecibels(clip.props.volume),color:clip.props.color,scale:clip.props.scale,opacity:clip.props.opacity}}))}
}

export function fromLegacy(legacy,old,tracks=[],makeProps=()=>({})) {
  const prior=new Map(old.map(clip=>[clip.id,clip]))
  const trackKinds=new Map(tracks.map(track=>[track.id,track.kind]))
  return legacy.clips.map(clip=>{
    const trackId=clip.track
    const sourceIn=clip.sourceIn/30
    const oldClip=prior.get(clip.id)??old.find(source=>source.trackId===trackId&&source.mediaId===clip.assetId&&
      sourceIn>=source.offset-1/30&&sourceIn<source.offset+source.duration+1/30)
    const kind=oldClip?.kind??trackKinds.get(trackId)??(trackId==='s1'?'subtitle':'motion')
    const keyframeOffset=oldClip?(sourceIn-oldClip.offset)/(oldClip.props.speed||1):0
    const keyframes=oldClip?.keyframes.filter(item=>item.t>=keyframeOffset-1/30&&
      item.t<=keyframeOffset+clip.length/30+1/30).map(item=>({...item,t:Math.max(0,item.t-keyframeOffset) }))??[]
    return {...oldClip,id:clip.id,trackId,kind,name:clip.name,start:clip.start/30,offset:sourceIn,duration:clip.length/30,
      mediaId:clip.assetId??oldClip?.mediaId,text:clip.props?.text??oldClip?.text,keyframes,props:oldClip?.props??makeProps()}
  })
}

export function legacyAssets(media) {
  return media.map(({url,...asset})=>asset)
}
