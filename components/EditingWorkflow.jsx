import {Captions,Check,LoaderCircle,Scissors,PanelsTopLeft,Sparkles,X} from 'lucide-react'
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
  const selectedCuts=result?.cuts.filter((_,index)=>!disabled.has(index)) ?? []
  const selectedCount=selectedCuts.length
  const stale=Boolean(result&&result.project!==project)
  const canApply=Boolean(result&&(skill.cleanup||result.segments.length>0||result.aspect||selectedCount>0)&&!stale)

  useEffect(()=>{
    const element=dialog.current
    if(element&&!element.open)element.showModal()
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
      const next=assembleSpeechEdit(project,{...result,cuts,compactGaps:skill.cleanup})
      if(onApply(project,next,frame=>rippleTime(frame,normalizeCuts(cuts)))===false){
        setError('A sequência mudou. Gere uma nova proposta antes de aplicar.')
      }
    } catch(failure) {setError(failure.message)}
  }

  return <dialog className="m-auto max-h-[min(88dvh,760px)] w-[calc(100vw-24px)] max-w-2xl overflow-hidden rounded-xl border border-border-strong bg-panel p-0 text-foreground shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm" ref={dialog} aria-labelledby="workflow-title" aria-describedby="workflow-description" onCancel={onClose}>
    <div className="flex max-h-[min(88dvh,760px)] flex-col">
      <header className="flex shrink-0 items-start gap-4 border-b border-border px-5 py-4 sm:px-6">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Scissors size={17} aria-hidden="true"/></span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Revisão do copiloto</p>
          <h2 id="workflow-title" className="mt-1 text-lg font-semibold tracking-tight">{initial.id==='templates'?'Modelos de montagem':skill.label}</h2>
          <p id="workflow-description" className="mt-1 text-sm leading-relaxed text-muted-foreground">Confira o que será alterado antes de aplicar ao projeto.</p>
        </div>
        <button type="button" className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Fechar etapa" onClick={onClose}><X size={16} aria-hidden="true"/></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
        {!result && <form className="flex flex-col gap-4" onSubmit={analyze}>
          <p className="text-sm leading-relaxed text-muted-foreground">{skill.description}</p>
          {initial.id==='templates'&&<label className="flex flex-col gap-2 text-sm font-medium">Modelo
            <select className="h-10 rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" value={mode} disabled={!!progress} onChange={event=>setMode(event.target.value)}>
              {['reel','interview','lesson'].map(id=><option key={id} value={id}>{skills[id].label}</option>)}
            </select>
          </label>}
          <label className="flex flex-col gap-2 text-sm font-medium">Faixa de fala
            <select className="h-10 rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" value={track} disabled={!!progress} onChange={event=>setTrack(event.target.value)}>
              <option value="">Automática · áudio ativo sem sobreposição</option>
              {project.tracks.filter(item=>['audio','video'].includes(item.type)).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {skill.captions && <label className="flex flex-col gap-2 text-sm font-medium">Idioma da legenda
            <select className="h-10 rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" value={language} disabled={!!progress} onChange={event=>setLanguage(event.target.value)}>
              {Object.entries(languages).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </select>
          </label>}
          <p className="rounded-lg border border-border bg-background/50 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">O áudio do trecho editado será enviado à OpenAI para transcrição. Limite de 10 minutos por análise.</p>
          <div className="flex flex-wrap gap-2">
            <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50" disabled={!!progress}><Sparkles size={15} aria-hidden="true"/>Analisar sequência</button>
            {progress&&<button className="min-h-10 rounded-md border border-border px-4 text-sm font-medium transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" type="button" onClick={onClose}>Cancelar</button>}
          </div>
        </form>}
        {progress&&<p role="status" className="mt-4 flex items-center gap-2 rounded-lg border border-border bg-background/50 p-3 text-sm text-muted-foreground"><LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true"/>{progress}</p>}
        {error&&<p role="alert" className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm leading-relaxed text-destructive">{error}</p>}
        {result&&<div className="flex flex-col gap-4">
          {skill.cleanup&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/50 px-4 py-3">
            <div><p className="text-sm font-semibold">{selectedCount} de {result.cuts.length} cortes selecionados</p><p className="mt-1 text-xs text-muted-foreground">Os trechos marcados serão removidos; desmarque os que deseja manter.</p></div>
            <span className="rounded-md bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">Proposta revisável</span>
          </div>}
          {skill.cleanup&&result.cuts.length===0&&<p className="rounded-lg border border-border bg-background/40 p-4 text-sm leading-relaxed text-muted-foreground">Nenhum corte seguro encontrado. Ao aplicar, os takes serão mantidos e unidos na ordem da timeline, sem lacunas.</p>}
          {!!result.cuts.length&&<ul className="flex max-h-[42dvh] flex-col gap-2 overflow-y-auto pr-1">
            {result.cuts.map((cut,index)=>{
              const included=!disabled.has(index)
              return <li key={`${cut.start}-${cut.end}`} className={`rounded-lg border p-3 transition-colors ${included?'border-primary/40 bg-primary/5':'border-border bg-background/35'}`}>
                <label className="flex cursor-pointer items-start gap-3">
                  <input className="mt-1 size-4 shrink-0 accent-primary" type="checkbox" checked={included} aria-label={`${included?'Remover':'Manter'} trecho ${index+1}`} onChange={event=>{
                    const checked=event.target.checked
                    setDisabled(previous=>{
                      const next=new Set(previous)
                      if(checked)next.delete(index)
                      else next.add(index)
                      return next
                    })
                  }}/>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-mono text-xs font-semibold tabular-nums">{subtitleTimecode(cut.start)} – {subtitleTimecode(cut.end)}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${included?'bg-primary/10 text-primary':'bg-muted text-muted-foreground'}`}>{included?'Remover trecho':'Manter trecho'}</span>
                    </span>
                    <span className="mt-1 block text-sm leading-relaxed text-foreground">{cut.reason}</span>
                    {cut.text&&<span className="mt-1 block text-xs leading-relaxed text-muted-foreground">Retirar “{cut.text}”{cut.keepText&&<> · Manter “{cut.keepText}”</>}</span>}
                  </span>
                </label>
              </li>
            })}
          </ul>}
          {skill.cleanup&&!!result.cuts.length&&<p className="text-xs leading-relaxed text-muted-foreground">Os cortes fecham os intervalos em todas as faixas para manter a sincronização.</p>}
          {!!result.segments.length&&<section className="rounded-lg border border-border bg-background/40 p-4">
            <h3 className="text-sm font-semibold">{result.segments.length} segmentos de legenda · {languages[language]}</h3>
            <ol className="mt-3 flex max-h-48 flex-col gap-2 overflow-y-auto">
              {result.segments.slice(0,5).map(segment=><li key={segment.id} className="flex gap-3 text-sm leading-relaxed"><span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{subtitleTimecode(segment.start)}</span><span>{segment.text}</span></li>)}
            </ol>
          </section>}
          {result.aspect&&<p className="rounded-lg border border-border bg-background/50 px-4 py-3 text-sm">Formato da proposta <strong className="ml-1 text-primary">{result.aspect}</strong></p>}
          {stale&&<p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">A sequência mudou durante a análise. Gere uma nova proposta antes de aplicar.</p>}
        </div>}
      </div>
      {result&&<footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-border bg-background/30 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <button type="button" className="min-h-10 rounded-md border border-border px-4 text-sm font-medium transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={()=>{setResult(null);setError('')}}>Voltar para opções</button>
        <button type="button" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50" disabled={!canApply} onClick={apply}><Check size={15} aria-hidden="true"/>{skill.cleanup?`Aplicar proposta · ${selectedCount} ${selectedCount===1?'corte':'cortes'}`:'Aplicar proposta'}</button>
      </footer>}
    </div>
  </dialog>
}
