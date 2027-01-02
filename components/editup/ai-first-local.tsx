'use client'

import {useEffect,useRef,useState} from 'react'
import {createWorkerClient,isLocalEditorOrigin,isTerminalJob,makeAutoRequest} from '@/lib/ai-first/worker-client.mjs'
import {validateManifest} from '@/lib/ai-first/manifest.mjs'

type Format={width:number;height:number;fps:number}
type WorkerClient=ReturnType<typeof createWorkerClient>
type Job=Awaited<ReturnType<WorkerClient['getJob']>>
const labels:Record<string,string>={queued:'Na fila',running:'Em execução',succeeded:'Render concluído',failed:'Falha',cancelled:'Cancelado',
  'analyze-and-plan':'Transcrição e seleção editorial',ingest:'Verificação dos originais',render:'Renderização',validate:'Validação técnica',bridge:'Preparação da timeline',complete:'Finalizado'}
const field='block w-full rounded-md border border-border bg-background px-2 py-1.5 text-[12px]'
const button='rounded-md border border-border px-3 py-1.5 text-[11px] font-medium disabled:opacity-50'
const message=(error:unknown)=>error instanceof Error?error.message:'Falha ao comunicar com o worker local.'

function wait(ms:number,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return}
    const cancel=()=>{clearTimeout(timer);reject(signal.reason)}
    const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve()},ms)
    signal.addEventListener('abort',cancel,{once:true})
  })
}
function download(blob:Blob,name:string){
  const url=URL.createObjectURL(blob)
  const anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.click()
  setTimeout(()=>URL.revokeObjectURL(url),30_000)
}

export function AIFirstLocal({format}:{format:Format}){
  const [local,setLocal]=useState<boolean|null>(null)
  const [token,setToken]=useState('')
  const [mode,setMode]=useState<'auto'|'render'>('auto')
  const [paths,setPaths]=useState('')
  const [brief,setBrief]=useState('')
  const [duration,setDuration]=useState('60')
  const [language,setLanguage]=useState('auto')
  const [consent,setConsent]=useState(false)
  const [manifest,setManifest]=useState<unknown>(null)
  const [job,setJob]=useState<Job|null>(null)
  const [reconnect,setReconnect]=useState('')
  const [busy,setBusy]=useState(false)
  const [cancelBusy,setCancelBusy]=useState(false)
  const [transfer,setTransfer]=useState('')
  const [notice,setNotice]=useState('')
  const [error,setError]=useState('')
  const [videoUrl,setVideoUrl]=useState('')
  const followRef=useRef<AbortController|null>(null)
  const fileRef=useRef<AbortController|null>(null)
  const cancelRef=useRef<AbortController|null>(null)
  const videoRef=useRef('')
  useEffect(()=>{
    setLocal(isLocalEditorOrigin(window.location.origin))
    return ()=>{followRef.current?.abort();fileRef.current?.abort();cancelRef.current?.abort();if(videoRef.current)URL.revokeObjectURL(videoRef.current)}
  },[])
  function releaseVideo(){
    if(videoRef.current)URL.revokeObjectURL(videoRef.current)
    videoRef.current='';setVideoUrl('')
  }
  const client=()=>createWorkerClient({token})
  async function follow(start:(api:WorkerClient,signal:AbortSignal)=>Promise<Job>,submitting:boolean){
    if(followRef.current)return
    const controller=new AbortController()
    followRef.current=controller
    setBusy(true);setNotice('');setError('');releaseVideo()
    if(submitting)setJob(null)
    let snapshot:Job|undefined
    try{
      const api=client()
      snapshot=await start(api,controller.signal)
      setJob(snapshot);setReconnect(snapshot.jobId)
      while(!isTerminalJob(snapshot.status)){
        await wait(1500,controller.signal)
        snapshot=await api.getJob(snapshot.jobId,controller.signal)
        setJob(snapshot)
      }
      if(snapshot.status==='failed')setError('O job falhou. Consulte o estado e os diagnósticos no workspace local.')
    }catch(cause){
      if(!controller.signal.aborted){
        setError(message(cause)+(submitting&&!snapshot?' Se a solicitação chegou ao worker, o job pode existir; confira o terminal antes de repetir.':''))
      }
    }finally{
      if(followRef.current===controller){followRef.current=null;setBusy(false)}
    }
  }
  function start(){
    setError('')
    if(mode==='auto'){
      try{
        if(!consent)throw new Error('Autorize o uso do provedor de IA antes de iniciar.')
        const request=makeAutoRequest({projectId:'local-'+crypto.randomUUID(),format,paths:paths.split(/\r?\n/).map(p=>p.trim()).filter(Boolean),brief,durationSeconds:Number(duration),language})
        setConsent(false)
        void follow((api,signal)=>api.submitAuto(request,true,signal),true)
      }catch(cause){setError(message(cause))}
    }else if(manifest)void follow((api,signal)=>api.submitManifest(manifest,signal),true)
  }
  async function cancel(){
    if(!job||isTerminalJob(job.status)||cancelRef.current)return
    const controller=new AbortController();cancelRef.current=controller
    setCancelBusy(true);setError('')
    try{
      const state=await client().cancelJob(job.jobId,controller.signal)
      setNotice(state.status==='cancelled'?'Cancelamento confirmado pelo worker.':'Solicitação de cancelamento enviada; aguardando confirmação.')
      setJob(state)
    }catch(cause){if(!controller.signal.aborted)setError(message(cause))}
    finally{if(cancelRef.current===controller){cancelRef.current=null;setCancelBusy(false)}}
  }
  async function fetchArtifact(kind:'timeline'|'video'){
    if(!job||job.status!=='succeeded'||fileRef.current)return
    const controller=new AbortController();fileRef.current=controller
    setTransfer(kind);setError('')
    try{
      const api=client()
      if(kind==='timeline')download(await api.getTimeline(job.jobId,controller.signal),'timeline-'+job.jobId+'.json')
      else{
        const blob=await api.getVideo(job,controller.signal)
        controller.signal.throwIfAborted()
        releaseVideo()
        videoRef.current=URL.createObjectURL(blob);setVideoUrl(videoRef.current)
        download(blob,'editup-'+job.jobId+'.mp4')
      }
    }catch(cause){if(!controller.signal.aborted)setError(message(cause))}
    finally{if(fileRef.current===controller){fileRef.current=null;setTransfer('')}}
  }
  if(local===false)return <p role="status" className="rounded border border-border p-3 text-xs text-muted-foreground">O worker AI-first é exclusivo da instalação local do EditUp, em HTTP localhost. Abra o editor local para executar essa modalidade.</p>
  if(local===null)return null
  const active=busy||cancelBusy||!!transfer
  return <section className="space-y-3 rounded-lg border border-border p-3" aria-label="AutoEdit AI-first local">
    <div>
      <h3 className="text-[13px] font-semibold">Editor AI-first local</h3>
      <p className="mt-1 text-[11px] text-muted-foreground">Inicie o worker em 127.0.0.1:4317 com um workspace autorizado e o mesmo endereço local deste editor. Os vídeos devem estar nessa pasta; nenhum original é enviado pelo navegador. A timeline atual não será alterada.</p>
    </div>
    <label className="block space-y-1 text-[11px]">
      <span>Token temporário exibido no terminal do worker</span>
      <input className={field} type="password" autoComplete="new-password" spellCheck={false} disabled={active} value={token} onChange={e=>setToken(e.target.value)} />
    </label>
    <div className="flex gap-2">
      <button type="button" aria-pressed={mode==='auto'} onClick={()=>setMode('auto')} disabled={active} className={button+(mode==='auto'?' bg-accent':'')}>Briefing com IA</button>
      <button type="button" aria-pressed={mode==='render'} onClick={()=>setMode('render')} disabled={active} className={button+(mode==='render'?' bg-accent':'')}>Manifesto sem IA</button>
    </div>
    {mode==='auto'?<>
      <label className="block space-y-1 text-[11px]">
        <span>Caminhos dos vídeos (relativos ao workspace, um por linha)</span>
        <textarea className={field} disabled={active} rows={3} placeholder={'videos/take-1.mp4\nvideos/take-2.mp4'} value={paths} onChange={e=>setPaths(e.target.value)} />
      </label>
      <label className="block space-y-1 text-[11px]">
        <span>Briefing de edição</span>
        <textarea className={field} disabled={active} rows={3} maxLength={4000} value={brief} onChange={e=>setBrief(e.target.value)} placeholder="Selecione as melhores falas para um vídeo curto." />
      </label>
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <label className="space-y-1"><span>Duração máxima (s)</span><input className={field} disabled={active} type="number" min={1} max={600} value={duration} onChange={e=>setDuration(e.target.value)} /></label>
        <label className="space-y-1"><span>Idioma da fala</span><select className={field} disabled={active} value={language} onChange={e=>setLanguage(e.target.value)}><option value="auto">Automático</option><option value="pt">Português</option><option value="en">Inglês</option><option value="es">Espanhol</option></select></label>
      </div>
      <p className="text-[11px] text-muted-foreground">Formato: {format.width}×{format.height}, {format.fps} fps. O Whisper local precisa estar configurado. A IA seleciona trechos de fala e o FFmpeg renderiza; não inclui motion, legendas animadas ou revisão estética automática nesta modalidade.</p>
      <label className="flex items-start gap-2 text-[11px]"><input type="checkbox" checked={consent} disabled={active} onChange={e=>setConsent(e.target.checked)} /><span>Autorizo uma chamada paga ao provedor configurado no worker, enviando briefing e transcrição textual dos trechos. O vídeo original não será enviado ao provedor.</span></label>
    </>:<label className="block space-y-1 text-[11px]"><span>Manifesto de edição JSON (cortes definidos, sem chamada de IA)</span>
      <input type="file" className="block w-full text-[11px]" accept=".json,application/json" disabled={active} onChange={async e=>{
        setManifest(null);setError('')
        const f=e.currentTarget.files?.[0]
        if(!f)return
        try{if(f.size>200_000)throw new Error('Manifesto excede 200 KB.');setManifest(validateManifest(JSON.parse(await f.text())))}
        catch(cause){setError(message(cause))}
      }}/>
    </label>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button+' bg-primary text-primary-foreground'} disabled={active||!token||!!(job&&!isTerminalJob(job.status))||(mode==='auto'?!consent||!paths.trim()||!brief.trim():!manifest)} onClick={start}>Iniciar edição local</button>
      {job&&!isTerminalJob(job.status)&&<button type="button" className={button} disabled={cancelBusy||!token} onClick={()=>void cancel()}>Cancelar job</button>}
      {busy&&<button type="button" className={button} onClick={()=>followRef.current?.abort()}>Parar acompanhamento</button>}
    </div>
    <div className="flex gap-2">
      <input className={field} aria-label="ID de um job existente" placeholder="ID de job existente" disabled={active} value={reconnect} onChange={e=>setReconnect(e.target.value)} />
      <button type="button" className={button} disabled={active||!reconnect||!token} onClick={()=>void follow((api,signal)=>api.getJob(reconnect.trim(),signal),false)}>Acompanhar</button>
    </div>
    <p className="text-[10px] text-muted-foreground">Fechar a janela ou parar o acompanhamento não cancela a execução no worker. Guarde o ID para acompanhar novamente.</p>
    {job&&<div aria-live="polite" className="space-y-2 rounded border border-border p-2 text-[11px]">
      <p className="font-semibold">{labels[job.status]??job.status} · {labels[job.phase]??job.phase}</p>
      <p className="break-all text-muted-foreground">Job: {job.jobId}</p>
      {job.result&&<>
        <p>{job.result.durationFrames} quadros · {(job.result.bytes/1024/1024).toFixed(1)} MiB. {job.result.needsVisualReview?'Validação técnica concluída; revisão visual humana pendente.':'Consulte o relatório de revisão do job.'}</p>
        <div className="flex gap-2 flex-wrap">
          <button type="button" className={button} disabled={active} onClick={()=>void fetchArtifact('video')}>Ver e baixar MP4</button>
          <button type="button" className={button} disabled={active} onClick={()=>void fetchArtifact('timeline')}>Baixar timeline JSON</button>
          {transfer&&<button type="button" className={button} onClick={()=>fileRef.current?.abort()}>Cancelar download</button>}
        </div>
        {transfer&&<p>Verificando e transferindo {transfer==='video'?'MP4':'timeline'}…</p>}
        {videoUrl&&<video className="w-full max-h-60 rounded bg-black" src={videoUrl} controls playsInline />}
        <p className="text-muted-foreground">Para editar manualmente, use Projetos → Importar timeline AI-first com o JSON e os originais. Arquivos grandes podem ser abertos na pasta .editup-ai-first/jobs/{job.jobId} do workspace.</p>
      </>}
    </div>}
    {notice&&<p role="status" className="text-[11px] text-muted-foreground">{notice}</p>}
    {error&&<p role="alert" className="break-words text-[11px] text-destructive">{error}</p>}
  </section>
}
