import {useEffect,useRef,useState} from 'react'
import {scanReference} from '../lib/reference-video.mjs'

export default function ReferenceVideo({onClose}) {
  const dialog = useRef(null)
  const video = useRef(null)
  const scan = useRef(null)
  const [file,setFile] = useState(null)
  const [url,setUrl] = useState('')
  const [duration,setDuration] = useState(0)
  const [start,setStart] = useState('0')
  const [progress,setProgress] = useState(null)
  const [result,setResult] = useState(null)
  const [error,setError] = useState('')

  useEffect(()=>{
    dialog.current.showModal()
    return ()=>scan.current?.abort()
  },[])
  useEffect(()=>{
    if (!file) return
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return ()=>URL.revokeObjectURL(objectUrl)
  },[file])

  async function analyze(event) {
    event.preventDefault()
    if (scan.current) return
    const offset = Number(start)
    if (!Number.isFinite(offset) || offset < 0 || offset >= duration) {
      setError('Informe um início dentro da duração do vídeo.')
      return
    }
    const controller = new AbortController()
    scan.current = controller
    video.current.pause()
    setError('')
    setResult(null)
    setProgress(0)
    try {
      const data = await scanReference(video.current,{
        start:offset,length:60,signal:controller.signal,
        onProgress:(done,total)=>setProgress(Math.round(100 * done / total))
      })
      setResult(data)
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message)
    } finally {
      scan.current = null
      if (!controller.signal.aborted) setProgress(null)
    }
  }

  return <dialog ref={dialog} className="settings-dialog" aria-labelledby="reference-title" onCancel={onClose}>
    <div className="settings-sheet">
      <div className="settings-title">
        <h2 id="reference-title">Vídeo → Template</h2>
        <button className="icon-btn" aria-label="Fechar referência" onClick={onClose}>×</button>
      </div>
      <div className="settings-body">
        <p>Analise até 60 segundos por vez para localizar possíveis cortes. A referência fica no navegador.</p>
        <label>Vídeo de referência
          <input type="file" accept="video/*,.mov,.m4v" disabled={progress!==null} onChange={event=>{
            setDuration(0)
            setResult(null)
            setError('')
            setStart('0')
            setUrl('')
            setFile(event.target.files[0] || null)
          }}/>
        </label>
        {url && <video key={url} ref={video} src={url} className="reference-preview" muted playsInline
          controls={progress===null} preload="metadata"
          onLoadedMetadata={event=>{
            const media=event.currentTarget
            if (Number.isFinite(media.duration) && media.duration>0 && media.videoWidth) setDuration(media.duration)
            else setError('O navegador não conseguiu abrir uma faixa de vídeo válida.')
          }}
          onError={()=>setError('Formato indisponível neste navegador. Tente usar MP4 ou WebM.')}/>}
        {duration>0 && <form className="settings-actions" onSubmit={analyze}>
          <label>Início (s)
            <input type="number" min="0" step="0.1" required value={start} disabled={progress!==null}
              onChange={event=>setStart(event.target.value)}/>
          </label>
          <button className="btn primary" disabled={progress!==null}>Analisar cortes</button>
        </form>}
        {progress!==null && <p role="status">Examinando quadros… {progress}%</p>}
        {error && <p role="alert">{error}</p>}
        {result && <section aria-label="Cortes sugeridos">
          <p>{result.start.toFixed(2)}–{result.end.toFixed(2)} s · {result.cuts.length} possíveis cortes</p>
          <small>Os tempos são aproximados. Movimento brusco e flashes podem aparecer na lista.</small>
          <ol className="reference-cuts">
            {result.cuts.map(cut=><li key={cut.seconds}><button className="btn"
              onClick={()=>{video.current.currentTime=cut.seconds}}>Ver em {cut.seconds.toFixed(2)} s</button></li>)}
          </ol>
        </section>}
      </div>
    </div>
  </dialog>
}
