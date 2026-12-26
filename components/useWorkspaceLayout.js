import {useEffect,useRef,useState} from 'react'
import {dragPane,fitPanes,paneMinimums,timelineMinimum,readWorkspaceLayout,saveWorkspaceLayout,timelineHeight} from '../lib/workspace-layout.mjs'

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
    if (index===3) {
      return {height,value:element.querySelector('.timeline').offsetHeight}
    }
    const widths=getComputedStyle(element).gridTemplateColumns.split(/\s+/).map(parseFloat)
    return {widths,width:element.clientWidth}
  }

  function resize(index,base,delta,save=false) {
    if (index===3) {
      update({...current.current,timeline:timelineHeight(base.value-delta,base.height)},save)
    } else if (base.widths.length===4 && base.width>0) {
      update({...current.current,ratios:dragPane(base.widths,index,delta).map(width=>width/base.width)},save)
    }
  }

  const style={}
  const widths=size.width>0 && layout.ratios ? fitPanes(layout.ratios,size.width) : null
  const timeline=size.height>0 ? timelineHeight(layout.timeline ?? 208,size.height) : 208
  if (widths) style['--workspace-columns']=widths.map(value=>value+'px').join(' ')
  if (size.height>0 && layout.timeline) style['--workspace-timeline']=timeline+'px'

  function accessibleValue(index) {
    if (index===3) return {min:timelineMinimum,max:timelineHeight(Infinity,size.height),now:timeline}
    const compact=size.width<=1250
    const first=compact?175:205
    const third=compact?240:272
    const space=Math.max(compact?545:580,size.width-first-third)
    const second=Math.max(compact?230:260,space/(compact?2.25:2.3))
    const columns=widths || [first,second,third,space-second]
    return {min:paneMinimums[index],max:Math.round(columns[index]+columns[index+1]-paneMinimums[index+1]),
      now:Math.round(columns[index])}
  }
  return {
    app,style,measure,resize,accessibleValue,
    persist:()=>saveWorkspaceLayout(current.current),
    reset:()=>update({},true)
  }
}
