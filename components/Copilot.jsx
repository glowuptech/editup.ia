import {ArrowUp} from 'lucide-react'
import {useEffect,useRef,useState} from 'react'
import {WorkflowShortcuts} from './EditingWorkflow'
import {skillForPrompt,languageForPrompt} from '../lib/editing-skills.mjs'
import {cloudClient} from '../lib/cloud.mjs'
import {requiresSpeechAnalysis,speechAnalysisMessage} from '../lib/assistant.mjs'
import {proposalFor} from '../lib/copilot.mjs'
import {focusPosition,sampleFocusFrames} from '../lib/reframe.mjs'
import {applyOperation} from '../lib/timeline.mjs'

async function sessionForLegacyKey() {
  try {return await cloudClient()?.auth.getSession()} catch {return null}
}

export default function Copilot({project,clip,asset,at,commit,openSettings,openWorkflow}) {
  const [prompt,setPrompt]=useState('')
  const [result,setResult]=useState(null)
  const [busy,setBusy]=useState(false)
  const request=useRef(null)
  useEffect(()=>()=>request.current?.abort(),[])
  const stale=result?.proposal && (result.project!==project || result.selection!==clip?.id)

  async function suggest(event) {
    event.preventDefault()
    if (!prompt.trim() || request.current) return
    const skill=skillForPrompt(prompt)
    if (skill) {
      openWorkflow(skill,languageForPrompt(prompt))
      return
    }
    if (requiresSpeechAnalysis(prompt)) {
      setResult({message:speechAnalysisMessage})
      return
    }
    const controller=new AbortController()
    request.current=controller
    setBusy(true)
    setResult(null)
    try {
      const {data}=await sessionForLegacyKey() || {}
      const headers={'Content-Type':'application/json'}
      if (data?.session) headers.Authorization='Bearer '+data.session.access_token
      async function ask(payload) {
        const response=await fetch('/api/copilot',{
          method:'POST',signal:controller.signal,headers,body:JSON.stringify(payload)
        })
        const body=await response.json()
        if (!response.ok) throw Error(body.error)
        return body
      }
      const body=await ask({prompt})
      if (['montage','captions'].includes(body.action)) {
        if (!controller.signal.aborted) openWorkflow(body.action,languageForPrompt(prompt))
        return
      }
      let proposal=proposalFor(body.action,clip,at)
      if (proposal?.op.type==='aspect' && asset?.kind==='video' && asset.file && clip &&
        !project.tracks.find(track=>track.id===clip.track)?.lock) {
        try {
          const {images,width,height}=await sampleFocusFrames(asset.file,clip,controller.signal)
          const focus=await ask({focus:images})
          if (focus.found) {
            proposal={op:{type:'reframe',id:clip.id,value:proposal.op.value,
              ...focusPosition(focus,width,height,proposal.op.value)},
              label:'Alterar formato para '+proposal.op.value+' e enquadrar o foco estimado no clipe selecionado'}
          } else {
            proposal.label+=' · foco visual incerto, ajuste o recorte se precisar'
          }
        } catch (failure) {
          if (controller.signal.aborted) throw failure
          proposal.label+=' · análise de foco indisponível, ajuste o recorte se precisar'
        }
      }
      if (proposal) applyOperation(project,proposal.op)
      if (!controller.signal.aborted) setResult(proposal ? {proposal,project,selection:clip?.id} :
        {message:'Peça uma mudança de formato, uma divisão no cursor ou a remoção do clipe selecionado.'})
    } catch(error) {
      if (!controller.signal.aborted) setResult({message:error.message,failed:true})
    } finally {
      request.current=null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <>
    <div className="messages">
      <div className="context">{project.aspect} · {clip?.name || 'Sem seleção'}</div>
      <p className="chat-hint">O GPT recebe o pedido e, para reenquadrar, até três quadros do clipe selecionado. Revise a proposta antes de aplicar.</p>
      <button type="button" className="btn" onClick={openSettings}>Configurar OpenAI</button>
      {result?.message && <p role={result.failed?'alert':'status'}>{result.message}</p>}
      {result?.proposal && <div className="msg assistant-msg">
        <div className="sender">PROPOSTA DO GPT</div>
        <div className="bubble">
          <p>{result.proposal.label}</p>
          {stale && <p>A sequência ou a seleção mudou. Solicite uma nova proposta.</p>}
          <div className="settings-actions">
            <button className="btn primary" disabled={stale} onClick={()=>{
              if (!stale && commit(result.proposal.op)) setResult({message:'Alteração aplicada. Você pode desfazer no editor.'})
            }}>Aplicar proposta</button>
            <button className="btn" onClick={()=>setResult(null)}>Descartar</button>
          </div>
        </div>
      </div>}
    </div>
    <form className="composer" onSubmit={suggest}>
      <WorkflowShortcuts openWorkflow={openWorkflow}/>
      <div className="chat-entry">
        <textarea aria-label="Pedido para o GPT" placeholder="Ex.: deixe o vídeo no formato quadrado"
          value={prompt} onChange={event=>setPrompt(event.target.value)} maxLength={1200} required/>
        <button className="send" disabled={busy || !prompt.trim()} aria-label="Pedir proposta ao GPT"><ArrowUp size={17} aria-hidden="true"/></button>
      </div>
      <small role="status">{busy?'Aguardando proposta…':'GPT · consultas usam a cota da API OpenAI'}</small>
    </form>
  </>
}
