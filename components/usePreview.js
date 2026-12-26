import {useEffect, useRef, useState} from 'react'

// One disposable proxy at a time. Never add it to the assets saved or exported.
export function usePreview(media, inform, pause) {
  const [preview,setPreview] = useState(null)
  const [progress,setProgress] = useState(null)
  const worker = useRef(null)
  const file = media?.kind==='video' ? media.file : null
  const ready = file && preview?.file===file
  const active = ready && preview.enabled

  useEffect(()=>()=>{ if (preview?.url) URL.revokeObjectURL(preview.url) },[preview?.url])
  useEffect(()=>()=>worker.current?.terminate(),[])

  function stop() {
    worker.current?.terminate()
    worker.current = null
    setProgress(null)
  }

  function toggle() {
    if (worker.current) return stop()
    if (!file) return
    pause()
    if (ready) return setPreview({...preview,enabled:!preview.enabled})
    function failed() {
      stop()
      inform('Prévia indisponível para este vídeo ou navegador. O original foi mantido.')
    }
    try {
      const task = new Worker(new URL('../lib/preview.worker.js',import.meta.url),{type:'module'})
      worker.current = task
      setProgress(0)
      task.onerror = failed
      task.onmessage = ({data})=>{
        if (worker.current!==task) return
        if (data.failed) return failed()
        if (!data.blob) return setProgress(data.progress)
        stop()
        setPreview({file,url:URL.createObjectURL(data.blob),enabled:true})
      }
      task.postMessage(file)
    } catch { failed() }
  }
  return {
    url:active ? preview.url : media?.url,
    label:progress!==null ? 'Cancelar · '+progress+'%' : active ? 'Ver original' :
      ready ? 'Usar prévia leve' : file ? 'Gerar prévia leve' : null,
    active, toggle, clear(){stop();setPreview(null)}
  }
}
