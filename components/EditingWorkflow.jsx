import {Captions,Scissors,PanelsTopLeft} from 'lucide-react'
import {useEffect,useRef,useState} from 'react'
import {languages,skills} from '../lib/editing-skills.mjs'
import {runEditingSkill} from '../lib/run-editing-skill.mjs'
import {assembleSpeechEdit,rippleTime,normalizeCuts} from '../lib/speech-edit.mjs'
import {subtitleTimecode} from '../lib/subtitles.mjs'

export function WorkflowShortcuts({openWorkflow}) {
  return <div className="chips workflow-shortcuts">
    <button type="button" onClick={()=>openWorkflow('montage')}><Scissors size={15} aria-hidden="true"/>Montagem inicial</button>
    <button type="button" onClick={()=>openWorkflow('captions')}><Captions size={15} aria-hidden="true"/>Adicionar legenda</button>
    <button type="button" onClick={()=>openWorkflow('templates')}><PanelsTopLeft size={15} aria-hidden="true"/>Modelos de montagem</button>
  </div>
}

export default function EditingWorkflow({initial,project,assets,onClose,onApply}) {
  const dialog=useRef(null)
  const job=useRef(null)
  const [mode,setMode]=useState(initial.id==='templates'?'reel':initial.id)
  const [language,setLanguage]=useState(initial.language||'original')
  const [track,setTrack]=useState('')
  const [progress,setProgress]=useState('')
  const [error,setError]=useState('')
  const [result,setResult]=useState(null)
  const [disabled,setDisabled]=useState(new Set())
  const skill=skills[mode]

  useEffect(()=>{
    dialog.current.showModal()
    return ()=>job.current?.abort()
  },[])

  async function analyze(event) {
    event.preventDefault()
    if(job.current)return
    const controller=new AbortController()
    job.current=controller
    setProgress('Preparando o áudio…')
    setError('')
    setResult(null)
    setDisabled(new Set())
    try{
      const plan=await runEditingSkill({project,assets,track,skill,language,signal:controller.signal,progress:setProgress})
      if(!controller.signal.aborted)setResult({...plan,project})
    }catch(failure){
      if(!controller.signal.aborted)setError(failure.message)
    }finally{
      job.current=null
      if(!controller.signal.aborted)setProgress('')
    }
  }

  function apply() {
    if(result.project!==project){
      setError('A sequência mudou. Gere uma nova proposta.')
      return
    }
    const cuts=result.cuts.filter((_,index)=>!disabled.has(index))
    try {
      const next=assembleSpeechEdit(project,{...result,cuts})
      onApply(project,next,frame=>rippleTime(frame,normalizeCuts(cuts)))
    } catch(failure) {setError(failure.message)}
  }

  return <dialog className="settings-dialog" ref={dialog} aria-labelledby="workflow-title"
    onCancel={onClose}>
    <div className="settings-sheet">
      <div className="settings-title">
        <h2 id="workflow-title">{initial.id==='templates'?'Modelos de montagem':skill.label}</h2>
        <button className="icon-btn" aria-label="Fechar etapa" onClick={onClose}>×</button>
      </div>
      <div className="settings-body">
        {!result && <form className="workflow-form" onSubmit={analyze}>
          {initial.id==='templates'&&<label>Modelo
            <select value={mode} disabled={!!progress} onChange={event=>setMode(event.target.value)}>
              {['reel','interview','lesson'].map(id=><option key={id} value={id}>{skills[id].label}</option>)}
            </select>
          </label>}
          <p>{skill.description}</p>
          <label>Faixa de fala
            <select value={track} disabled={!!progress} onChange={event=>setTrack(event.target.value)}>
              <option value="">Automática · áudio ativo sem sobreposição</option>
              {project.tracks.filter(item=>['audio','video'].includes(item.type)).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {skill.captions && <label>Idioma da legenda
            <select value={language} disabled={!!progress} onChange={event=>setLanguage(event.target.value)}>
              {Object.entries(languages).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </select>
          </label>}
          <small>O áudio do trecho editado é enviado à OpenAI para transcrição. Limite de 10 minutos por análise.</small>
          <div className="settings-actions">
            <button className="btn primary" disabled={!!progress}>Analisar sequência</button>
            {progress&&<button className="btn" type="button" onClick={onClose}>Cancelar</button>}
          </div>
        </form>}
        {progress&&<p role="status">{progress}</p>}
        {error&&<p role="alert">{error}</p>}
        {result&&<>
          {skill.cleanup&&<p>{result.cuts.length} cortes sugeridos. Desmarque o que quiser manter.</p>}
          {!!result.cuts.length&&<ol className="workflow-review">
            {result.cuts.map((cut,index)=><li key={index}>
              <label><input type="checkbox" checked={!disabled.has(index)} onChange={event=>{
                const checked=event.target.checked
                setDisabled(previous=>{
                  const next=new Set(previous)
                  if(checked)next.delete(index)
                  else next.add(index)
                  return next
                })
              }}/>
                <span>{subtitleTimecode(cut.start)} – {subtitleTimecode(cut.end)} · {cut.reason}</span>
              </label>
              {cut.text&&<small>Remover “{cut.text}” · Manter “{cut.keepText}”</small>}
            </li>)}
          </ol>}
          {skill.cleanup&&!!result.cuts.length&&<small>Os cortes fecham os intervalos em todas as faixas para manter a sincronização.</small>}
          {!!result.segments.length&&<>
            <p>{result.segments.length} segmentos de legenda · {languages[language]}</p>
            <ol className="workflow-review">
              {result.segments.slice(0,5).map(segment=><li key={segment.id}>
                <small>{subtitleTimecode(segment.start)}</small> {segment.text}
              </li>)}
            </ol>
          </>}
          {result.aspect&&<p>Formato da proposta · {result.aspect}</p>}
          <div className="settings-actions">
            <button className="btn primary" disabled={(!result.segments.length&&!result.aspect&&result.cuts.length===disabled.size)||result.project!==project}
              onClick={apply}>Aplicar proposta</button>
            <button className="btn" onClick={()=>{setResult(null);setError('')}}>Voltar</button>
          </div>
        </>}
      </div>
    </div>
  </dialog>
}
