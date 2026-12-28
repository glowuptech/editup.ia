import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,Check,LoaderCircle,Play,Scissors,Sparkles} from 'lucide-react'
import {runEditingSkill} from '../lib/run-editing-skill.mjs'
import {skills} from '../lib/editing-skills.mjs'
import {assembleSpeechEdit,normalizeCuts,rippleTime} from '../lib/speech-edit.mjs'
import {end,sec,trackOf} from '../lib/timeline.mjs'

const phases=[['prepare','Preparar áudio'],['transcribe','Transcrever trecho'],['compare','Revisar cortes']]
const seconds=frame=>new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2}).format(sec(frame))+' s'

export default function MontageWorkspace({project,assets,selection,frame,onClose,onApply,onPreview}) {
  const job=useRef(null)
  const [scope,setScope]=useState(selection?'clip':'sequence')
  const [track,setTrack]=useState('')
  const [progress,setProgress]=useState(null)
  const [result,setResult]=useState(null)
  const [focused,setFocused]=useState(0)
  const [rejected,setRejected]=useState(new Set())
  const [error,setError]=useState('')
  useEffect(()=>()=>job.current?.abort(),[])
  const stale=result && result.project!==project
  const chosen=result?.cuts.filter((_,index)=>!rejected.has(index)) ?? []
  const selectedCut=result?.cuts[focused]
  const ranges=normalizeCuts(chosen)
  const savings=ranges.reduce((sum,cut)=>sum+cut.end-cut.start,0)

  async function analyze(event) {
    event.preventDefault()
    if(job.current)return
    const controller=new AbortController()
    job.current=controller
    setError('')
    setProgress({phase:'prepare',label:'Preparando o áudio…',scanned:0,total:0})
    setResult(null)
    setRejected(new Set())
    setFocused(0)
    const clip=scope==='clip'?selection:null
    const linked=clip?.linkId && project.clips.find(item=>item.linkId===clip.linkId &&
      trackOf(project,item.track)?.type==='audio')
    const sourceTrack=track || linked?.track || (clip && !clip.audioSeparated ? clip.track:'') || ''
    try{
      const plan=await runEditingSkill({
        project,assets,skill:skills.montage,language:'original',track:sourceTrack,
        range:clip?{start:clip.start,end:end(clip)}:undefined,signal:controller.signal,
        progress:()=>{},report:setProgress
      })
      if(!controller.signal.aborted)setResult({...plan,project})
    }catch(failure){
      if(!controller.signal.aborted)setError(failure.message)
    }finally{
      job.current=null
      if(!controller.signal.aborted)setProgress(null)
    }
  }

  function toggle(index) {
    setRejected(previous=>{
      const next=new Set(previous)
      if(next.has(index))next.delete(index)
      else next.add(index)
      return next
    })
  }

  function apply() {
    if(stale)return
    try {
      const next=assembleSpeechEdit(project,{cuts:ranges,compactGaps:true})
      if(!onApply(project,next,frame=>rippleTime(frame,ranges)))setError('A sequência mudou. Analise novamente.')
    }catch(failure){setError(failure.message)}
  }

  const percent=progress?.total?Math.min(100,Math.round(100*progress.scanned/progress.total)):0
  const span=result?Math.max(1,result.end-result.start):1
  const marker=value=>Math.max(0,Math.min(100,100*(value-(result?.start ?? 0))/span))
  const play=(after,cut)=>onPreview(cut?Math.max(result.start,cut.start-50):result.start,
    cut?Math.min(result.end,cut.end+65):result.end,after?ranges:[])

  return <section className="montage-workspace" aria-labelledby="montage-title">
    <header className="montage-header">
      <button className="icon-btn" type="button" title="Voltar ao chat" aria-label="Voltar ao chat" onClick={onClose}><ArrowLeft size={16}/></button>
      <h2 id="montage-title">Montagem inicial</h2>
      <Sparkles className="montage-accent" size={17} aria-hidden="true"/>
    </header>
    <div className="montage-content">
      {!progress && !result && <form className="montage-setup" onSubmit={analyze}>
        <p>Analise todos os takes na ordem da timeline. Revise os cortes; ao aplicar, os trechos restantes serão unidos sem lacunas.</p>
        {selection&&<label>Trecho
          <select value={scope} onChange={e=>setScope(e.target.value)}>
            <option value="clip">Clipe selecionado · {seconds(selection.length)}</option>
            <option value="sequence">Sequência inteira</option>
          </select>
        </label>}
        <details>
          <summary>Faixa de fala</summary>
          <select aria-label="Faixa de fala" value={track} onChange={e=>setTrack(e.target.value)}>
            <option value="">Automática</option>
            {project.tracks.filter(lane=>['audio','video'].includes(lane.type)).map(lane=>
              <option key={lane.id} value={lane.id}>{lane.name}</option>)}
          </select>
        </details>
        <small>Envia o áudio do trecho à OpenAI. Até 10 min por análise.</small>
        <button className="btn primary" type="submit"><Sparkles size={16}/>Analisar {scope==='clip'?'clipe':'sequência'}</button>
      </form>}
      {progress&&<div className="montage-progress">
        <div className="montage-progress-head"><LoaderCircle className="spinning" size={24} aria-hidden="true"/>
          <div role="status"><strong>{progress.label}</strong>
          <small>{progress.total?seconds(progress.scanned)+' de '+seconds(progress.total)+' transcritos':'Lendo a mídia da timeline'}</small></div>
          {progress.total>0&&<b>{percent}%</b>}
        </div>
        <progress aria-label="Áudio transcrito" max={100} value={progress.total?percent:undefined}/>
        <ol>{phases.map(([id,label],index)=>{
          const step=phases.findIndex(([name])=>name===progress.phase)
          return <li key={id} aria-current={index===step?'step':undefined}>
            <span>{index<step?<Check size={13}/>:index+1}</span>{label}
          </li>
        })}</ol>
      </div>}
      {result&&<div className="montage-review">
        <div className="montage-summary">
          <div><strong>{seconds(result.scanned)}</strong><small>Áudio analisado</small></div>
          <div><strong>{chosen.length}/{result.cuts.length}</strong><small>Cortes selecionados</small></div>
          <div><strong>{seconds(savings)}</strong><small>Tempo a remover</small></div>
        </div>
        {result.phrases?.length>0&&<details className="montage-plan">
          <summary>Plano da IA · {result.phrases.length} {result.phrases.length===1?'frase revisada':'frases revisadas'}</summary>
          <ol>{result.phrases.map(phrase=>{
            const decision=result.decisions?.find(item=>item.id===phrase.id)
            const proposed=decision?.remove&&result.cuts.some(cut=>cut.phraseId===phrase.id)
            return <li key={phrase.id}>
              <span className={proposed?'remove':'keep'}>{proposed?'Propor corte':'Manter'}</span>
              <div><strong>{seconds(phrase.start)} – {seconds(phrase.end)}</strong> “{phrase.text}”
                <small>{decision?.reason||'Sem avaliação registrada.'}</small></div>
            </li>
          })}</ol>
        </details>}
        <div className="montage-ruler" aria-label="Mapa dos cortes">
          {result.coverage.map((item,index)=><span className="montage-coverage" key={index}
            style={{left:marker(item.start)+'%',width:(marker(item.end)-marker(item.start))+'%'}}/>)}
          {result.cuts.map((cut,index)=><button type="button" key={index}
            className={'montage-marker'+(index===focused?' current':'')+(rejected.has(index)?' rejected':'')}
            style={{left:marker(cut.start)+'%',width:(marker(cut.end)-marker(cut.start))+'%'}}
            aria-label={'Corte '+(index+1)+' em '+seconds(cut.start)} title={cut.reason}
            onClick={()=>setFocused(index)}/>)}
          <span className="montage-cursor" style={{left:marker(frame)+'%'}}/>
        </div>
        <div className="montage-scale"><span>{seconds(result.start)}</span><span>{seconds(result.end)}</span></div>
        <div className="montage-buttons">
          <button className="btn" disabled={stale} onClick={()=>play(false)}><Play size={14}/>Original</button>
          <button className="btn" disabled={stale||!ranges.length} onClick={()=>play(true)}><Play size={14}/>Com cortes</button>
        </div>
        {selectedCut?<div className="montage-current">
          <label><input type="checkbox" checked={!rejected.has(focused)} onChange={()=>toggle(focused)}/>Incluir corte {focused+1}</label>
          <strong>{selectedCut.reason} · {seconds(selectedCut.end-selectedCut.start)}</strong>
          {selectedCut.text&&<small>Retirar “{selectedCut.text}”{selectedCut.keepText&&<><br/>Manter “{selectedCut.keepText}”</>}</small>}
          {selectedCut.detail&&<small>{selectedCut.detail}</small>}
          <div className="montage-buttons">
            <button className="btn" disabled={stale} onClick={()=>play(false,selectedCut)}><Play size={14}/>Trecho original</button>
            <button className="btn" disabled={stale||rejected.has(focused)} onClick={()=>play(true,selectedCut)}><Scissors size={14}/>Ouvir emenda</button>
          </div>
          <div className="montage-pagination">
            <button className="btn" disabled={focused===0} onClick={()=>setFocused(focused-1)}>Anterior</button>
            <small>{focused+1} de {result.cuts.length}</small>
            <button className="btn" disabled={focused===result.cuts.length-1} onClick={()=>setFocused(focused+1)}>Próximo</button>
          </div>
        </div>:<p>Nenhum corte seguro foi encontrado neste trecho.</p>}
        {stale&&<p role="alert">A sequência mudou. Gere outra análise.</p>}
      </div>}
      {error&&<p role="alert" className="montage-error">{error}</p>}
    </div>
    {(progress||result)&&<footer className="montage-footer">
      {progress?<button className="btn" onClick={onClose}>Cancelar análise</button>:<>
        <small>Os takes restantes serão unidos na ordem atual, sem lacunas entre clipes.</small>
        <button className="btn" onClick={()=>{setError('');setResult(null);onPreview()}}>Reanalisar</button>
        <button className="btn primary" disabled={stale} onClick={apply}><Check size={15}/>Montar sequência · {chosen.length} {chosen.length===1?'corte':'cortes'}</button>
      </>}
    </footer>}
  </section>
}
