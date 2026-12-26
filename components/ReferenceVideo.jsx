import {useEffect,useRef,useState} from 'react'
import SceneMap from './SceneMap'
import {createSceneMap,readSceneMap} from '../lib/scene-map.mjs'
import {frames} from '../lib/timeline.mjs'
import {scanReference} from '../lib/reference-video.mjs'

export default function ReferenceVideo({onClose}) {
  const dialog = useRef(null)
  const video = useRef(null)
  const scan = useRef(null)
  const revision = useRef(0)
  const [file,setFile] = useState(null)
  const [url,setUrl] = useState('')
  const [duration,setDuration] = useState(0)
  const [start,setStart] = useState('0')
  const [progress,setProgress] = useState(null)
  const [map,setMap] = useState(null)

  function sourceMetadata() {
    return {name:file.name,durationFrames:frames(duration),width:video.current.videoWidth,height:video.current.videoHeight}
  }

  async function restoreMap(input) {
    if (!input) return
    const attempt=++revision.current
    setError('')
    try {
      if (input.size>40*1024*1024) throw Error('O arquivo de mapa excede 40 MiB.')
      const saved=readSceneMap(JSON.parse(await input.text()))
      if (attempt!==revision.current) return
      const source=sourceMetadata()
      if (Object.keys(source).some(key=>saved.source[key]!==source[key])) {
        throw Error('Escolha o vídeo de referência usado para criar este mapa.')
      }
      setMap(saved)
    } catch (failure) {
      if (attempt!==revision.current) return
      setError(failure.name==='ZodError' || failure instanceof SyntaxError ? 'O arquivo não contém um mapa de cenas válido.' : failure.message)
    }
  }
  const [error,setError] = useState('')

  useEffect(()=>{
    dialog.current.showModal()
    return ()=>{revision.current++;scan.current?.abort()}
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
    revision.current++
    const controller = new AbortController()
    scan.current = controller
    video.current.pause()
    setError('')
    setProgress(0)
    try {
      const data = await scanReference(video.current,{
        start:offset,length:60,signal:controller.signal,
        onProgress:(done,total)=>setProgress(Math.round(100 * done / total))
      })
      setMap(createSceneMap(sourceMetadata(),data))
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
            revision.current++
            setDuration(0)
            setMap(null)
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
        {duration>0 && progress===null && <label>Abrir mapa JSON
          <input type="file" accept=".json,application/json" onChange={event=>{
            const [input]=event.target.files
            event.target.value=''
            restoreMap(input)
          }}/>
        </label>}
        {map && progress===null && <SceneMap key={map.scenes[0].id} map={map} onChange={setMap} video={video}/>}
      </div>
    </div>
  </dialog>
}
