'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,Check,LoaderCircle,Play,Sparkles} from 'lucide-react'
import {runEditingSkill} from '../lib/run-editing-skill.mjs'
import {phrasesFromWords} from '../lib/montage-analysis.mjs'
import {sampleFocusFrames} from '../lib/reframe.mjs'
import {readMotionPlan} from '../lib/motion-plan.mjs'
import {frames,sec,end,trackOf} from '../lib/timeline.mjs'
import {cloudClient} from '../lib/cloud.mjs'

const kinds=[['impact','Título de impacto'],['lower-third','Tarja inferior'],['split','Duas ideias'],
  ['caption','Fala em destaque'],['stat','Número em destaque']]

export default function MotionWorkspace({project,assets,target,reference,onClose,onPreview,onApply,onSeek}){
  const [primary,setPrimary]=useState('#b8b5ff')
  const [secondary,setSecondary]=useState('#242849')
  const [brief,setBrief]=useState('')
  const [status,setStatus]=useState('')
  const [plan,setPlan]=useState(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const original=useRef(project)
  const job=useRef(null)
  useEffect(()=>()=>job.current?.abort(),[])
  const asset=assets.find(item=>item.id===target?.assetId)
  const referenceAsset=assets.find(item=>item.id===reference?.previewAssetId)
  const stale=original.current!==project

  async function generate(){
    if(busy)return
    const controller=new AbortController();job.current=controller
    setBusy(true);setPlan(null);onPreview(null);setError('')
    try{
      if(!target||!asset?.file)throw Error('Selecione um vídeo original disponível na timeline.')
      if(target.length>1800)throw Error('Selecione um clipe de até 60 segundos para este motion.')
      let phrases=[]
      if(asset.hasAudio!==false){
        setStatus('Transcrevendo a fala do vídeo atual…')
        const linked=target.linkId&&project.clips.find(item=>item.linkId===target.linkId&&trackOf(project,item.track)?.type==='audio')
        const transcript=await runEditingSkill({project,assets,track:linked?.track||target.track,
          range:{start:target.start,end:end(target)},skill:{motionAnalysis:true},language:'original',
          signal:controller.signal,progress:setStatus})
        phrases=transcript.words?.length?phrasesFromWords(transcript.words):transcript.segments
      }
      setStatus('Analisando quadros do vídeo e da referência…')
      const visual=await sampleFocusFrames(asset.file,target,controller.signal).catch(()=>({images:[]}))
      const referenceVisual=referenceAsset?.file
        ? await sampleFocusFrames(referenceAsset.file,{sourceIn:0,length:frames(referenceAsset.duration)},controller.signal).catch(()=>({images:[]}))
        : {images:reference.previewData?[reference.previewData]:[]}
      controller.signal.throwIfAborted()
      setStatus('Criando cenas, textos e tempos do motion…')
      const {data}=await cloudClient()?.auth.getSession()||{}
      const headers={'Content-Type':'application/json'}
      if(data?.session)headers.Authorization='Bearer '+data.session.access_token
      const response=await fetch('/api/motion-plan',{method:'POST',signal:controller.signal,headers,
        body:JSON.stringify({name:reference.name,referenceCode:reference.sourceCode,referencePrompt:reference.prompt,
          brief,duration:target.length,primary,secondary,
          phrases:phrases.slice(0,100).map(item=>({start:Math.max(0,item.start-target.start),
            end:Math.max(1,item.end-target.start),text:item.text.slice(0,350)})),
          referenceImages:referenceVisual.images,videoImages:visual.images})})
      const result=await response.json().catch(()=>null)
      if(!response.ok)throw Error(result?.error||'Não foi possível gerar o motion.')
      const checked=readMotionPlan(result,target.length)
      if(!controller.signal.aborted){setPlan(checked);onPreview(checked);onSeek(target.start+checked.scenes[0].start+5)}
    }catch(cause){if(!controller.signal.aborted)setError(cause.message)}
    finally{job.current=null;if(!controller.signal.aborted){setBusy(false);setStatus('')}}
  }

  function changeScene(index,key,value){
    try{
      const next=readMotionPlan({...plan,scenes:plan.scenes.map((scene,i)=>i===index?{...scene,[key]:value}:scene)},target.length)
      setPlan(next);onPreview(next)
    }catch(cause){setError(cause.message)}
  }
  function updateColor(which,value){
    const next={...plan,[which]:value}
    if(which==='primary')setPrimary(value);else setSecondary(value)
    if(plan){setPlan(next);onPreview(next)}
  }
  function apply(){
    try{
      if(stale)throw Error('A sequência mudou. Gere o motion novamente.')
      onApply(readMotionPlan(plan,target.length),target,reference)
    }catch(cause){setError(cause.message)}
  }

  return <section className="motion-workspace" aria-label="Gerar motion para o vídeo">
    <header className="montage-header"><button className="icon-btn" aria-label="Voltar ao chat" onClick={onClose}><ArrowLeft size={16}/></button>
      <h2>Motion para o seu vídeo</h2><Sparkles size={17} className="montage-accent"/></header>
    <div className="motion-workspace-body">
      <p>Referência: <strong>{reference.name}</strong><br/>Vídeo atual: <strong>{target?.name||'Nenhum vídeo'}</strong></p>
      <div className="motion-colors"><label>Cor principal<input aria-label="Cor principal" type="color" value={primary} onChange={e=>updateColor('primary',e.target.value)}/></label>
        <label>Cor de apoio<input aria-label="Cor de apoio" type="color" value={secondary} onChange={e=>updateColor('secondary',e.target.value)}/></label></div>
      <label className="motion-brief">Objetivo e preferências<textarea rows={3} maxLength={800} value={brief} onChange={e=>setBrief(e.target.value)} placeholder="Ex.: enfatize a oferta no final e use um ritmo discreto"/></label>
      {!plan&&<button className="btn primary" disabled={busy||!target} onClick={generate}><Sparkles size={15}/>{busy?'Analisando vídeo…':'Analisar e gerar motion'}</button>}
      {busy&&<p className="motion-running" role="status"><LoaderCircle className="spinning" size={18}/>{status}</p>}
      {plan&&<><p className="motion-plan-count">{plan.scenes.length} cenas geradas. Revise os textos e veja cada cena no monitor.</p>
        <div className="motion-scenes">{plan.scenes.map((scene,index)=><div className="motion-scene-card" key={index}>
          <button className="btn" onClick={()=>onSeek(target.start+scene.start+5)}><Play size={13}/>{sec(scene.start).toFixed(1)}–{sec(scene.start+scene.length).toFixed(1)} s</button>
          <select aria-label={'Estilo da cena '+(index+1)} value={scene.variant} onChange={e=>changeScene(index,'variant',e.target.value)}>
            {kinds.map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select>
          <input aria-label={'Título da cena '+(index+1)} maxLength={90} value={scene.title} onChange={e=>changeScene(index,'title',e.target.value)}/>
          <input aria-label={'Texto secundário da cena '+(index+1)} maxLength={140} value={scene.subtitle} onChange={e=>changeScene(index,'subtitle',e.target.value)}/>
        </div>)}</div>
        <div className="motion-workspace-actions"><button className="btn" onClick={generate}>Gerar outra versão</button>
          <button className="btn primary" disabled={stale} onClick={apply}><Check size={15}/>Aplicar cenas na timeline</button></div></>}
      {error&&<p role="alert" className="montage-error">{error}</p>}
      <small>O código importado orienta o estilo. O editor gera cenas seguras e editáveis; esta versão não executa o código original.</small>
    </div>
  </section>
}
