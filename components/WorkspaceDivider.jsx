import {useRef,useState} from 'react'

export default function WorkspaceDivider({index,label,layout}) {
  const gesture=useRef(null)
  const [dragging,setDragging]=useState(false)
  const horizontal=index===2
  const value=layout.accessibleValue(index)

  function position(event) {
    return horizontal?event.clientY:event.clientX
  }
  function finish(event) {
    if (gesture.current?.id!==event.pointerId) return
    gesture.current=null
    setDragging(false)
    layout.persist()
  }

  return <div className={'workspace-divider divider-'+index+(dragging?' dragging':'')}
    role="separator" aria-label={label} aria-orientation={horizontal?'horizontal':'vertical'}
    aria-valuemin={value.min} aria-valuemax={Math.max(value.now,value.max)} aria-valuenow={value.now}
    aria-valuetext={value.now+' pixels'}
    tabIndex={0} title={label+' · arraste ou use as setas · duplo clique para restaurar'}
    onPointerDown={event=>{
      if (event.button!==0) return
      event.preventDefault()
      event.currentTarget.focus()
      gesture.current={id:event.pointerId,start:position(event),base:layout.measure(index)}
      event.currentTarget.setPointerCapture(event.pointerId)
      setDragging(true)
    }}
    onPointerMove={event=>{
      const active=gesture.current
      if (active?.id===event.pointerId) layout.resize(index,active.base,position(event)-active.start)
    }}
    onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
    onDoubleClick={layout.reset}
    onKeyDown={event=>{
      if (event.key==='Home') {
        event.preventDefault()
        layout.reset()
        return
      }
      const negative=horizontal?'ArrowUp':'ArrowLeft'
      const positive=horizontal?'ArrowDown':'ArrowRight'
      if (event.key!==negative && event.key!==positive) return
      event.preventDefault()
      layout.resize(index,layout.measure(index),(event.key===negative?-1:1)*(event.shiftKey?40:12),true)
    }}/>
}
