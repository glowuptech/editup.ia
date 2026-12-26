import {useEffect,useRef} from 'react'
import {subtitleTimecode} from '../lib/subtitles.mjs'

export default function SubtitleImport({draft,error,onApply,onClose}) {
  const dialog=useRef(null)
  useEffect(()=>{dialog.current.showModal()},[])
  return <dialog className="settings-dialog" ref={dialog} aria-labelledby="subtitle-title"
    onCancel={onClose} onClick={event=>{if (event.target===dialog.current) onClose()}}>
    <div className="settings-sheet">
      <div className="settings-title">
        <h2 id="subtitle-title">Revisar legendas</h2>
        <button className="icon-btn" aria-label="Fechar revisão" onClick={onClose}>×</button>
      </div>
      <div className="settings-body">
        <p>O arquivo insere {draft.cues.length} {draft.cues.length===1?'legenda':'legendas'} nos horários originais do SRT.</p>
        <ol className="subtitle-review">
          {draft.cues.slice(0,5).map((cue,index)=><li key={index}>
            <small>{subtitleTimecode(cue.start)} – {subtitleTimecode(cue.start+cue.length)}</small>
            <p>{cue.text}</p>
          </li>)}
        </ol>
        {draft.cues.length>5 && <p>Mais {draft.cues.length-5} no arquivo.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="settings-actions">
          <button className="btn primary" onClick={onApply} disabled={!!error}>Inserir legendas</button>
          <button className="btn" onClick={onClose}>Cancelar</button>
        </div>
      </div>
    </div>
  </dialog>
}
