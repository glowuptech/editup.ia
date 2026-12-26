import {useEffect,useRef} from 'react'
import {getProps,sec} from '../lib/timeline.mjs'

function synchronize(element,clip,frame,playing) {
  if (!element || !Number.isFinite(element.duration)) return
  const target=sec(clip.sourceIn+frame-clip.start)
  if (Math.abs(element.currentTime-target)>(playing?0.23:0.02)) {
    element.currentTime=Math.min(Math.max(0,element.duration-0.01),Math.max(0,target))
  }
  element.volume=getProps(clip).volume/100
  if (playing && element.paused) element.play().catch(()=>{})
  else if (!playing && !element.paused) element.pause()
}

export default function TimelineMedia({clip,frame,playing,src,audioOnly=false,style,onError}) {
  const media=useRef(null)
  useEffect(()=>{
    synchronize(media.current,clip,frame,playing)
  },[clip,frame,playing,src])
  const properties={
    ref:media,src,preload:'auto',
    onLoadedMetadata:()=>synchronize(media.current,clip,frame,playing),
    onError
  }
  return audioOnly ? <audio {...properties}/> :
    <video {...properties} playsInline muted={!!clip.audioSeparated} style={style}/>
}
