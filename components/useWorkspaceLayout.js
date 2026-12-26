import {useEffect,useRef,useState} from 'react'
import {dragPane,fitPanes,paneMinimums,timelineMinimum,readWorkspaceLayout,saveWorkspaceLayout,timelineHeight,defaultTimelineHeight} from '../lib/workspace-layout.mjs'

export function useWorkspaceLayout() {
  const app=useRef(null)
  const [layout,setLayout]=useState({})
  const current=useRef({})
  const [size,setSize]=useState({width:0,height:0})
  useEffect(()=>{
    current.current=readWorkspaceLayout()
    setLayout(current.current)
    const observer=new ResizeObserver(([entry])=>{
      setSize({width:entry.contentRect.width,height:entry.contentRect.height})
    })
    observer.observe(app.current)
    return ()=>observer.disconnect()
  },[])

  function update(next,save=false) {
    current.current=next
    setLayout(next)
    if (save) saveWorkspaceLayout(next)
  }

  function measure(index) {
    const element=app.current
    const height=element.clientHeight
    if (index===2) {
      return {height,value:element.querySelector('.timeline').offsetHeight}
    }
    const widths=getComputedStyle(element).gridTemplateColumns.split(/\s+/).map(parseFloat)
    return {widths,width:element.clientWidth}
  }

  function resize(index,base,delta,save=false) {
    if (index===2) {
      update({...current.current,timeline:timelineHeight(base.value-delta,base.height)},save)
    } else if (base.widths.length===paneMinimums.length && base.width>0) {
      update({...current.current,ratios:dragPane(base.widths,index,delta).map(width=>width/base.width)},save)
    }
  }

  const style={}
  const widths=size.width>0 && layout.ratios ? fitPanes(layout.ratios,size.width) : null
  const timeline=size.height>0
    ? layout.timeline?timelineHeight(layout.timeline,size.height):defaultTimelineHeight(size.height)
    : 280
  if (widths) style['--workspace-columns']=widths.map(value=>value+'px').join(' ')
  if (size.height>0) style['--workspace-timeline']=timeline+'px'

  function accessibleValue(index) {
    if (index===2) return {min:timelineMinimum,max:timelineHeight(Infinity,size.height),now:timeline}
    const first=Math.max(180,Math.min(256,size.width*0.18))
    const space=Math.max(620,size.width-first)
    const center=Math.max(300,space/2.15)
    const columns=widths || [first,center,space-center]
    return {min:paneMinimums[index],max:Math.round(columns[index]+columns[index+1]-paneMinimums[index+1]),
      now:Math.round(columns[index])}
  }
  return {
    app,style,measure,resize,accessibleValue,
    persist:()=>saveWorkspaceLayout(current.current),
    reset:()=>update({},true)
  }
}
