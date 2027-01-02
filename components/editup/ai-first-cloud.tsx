'use client'

import {useEffect,useRef,useState} from 'react'
import type {useEditor} from '@/lib/editup/store'
import {cloudClient} from '@/lib/cloud.mjs'
import {buildCloudCandidates,createCloudClient,CLOUD_INPUT_LIMIT,validateCloudFiles} from '@/lib/ai-first/cloud-client.mjs'
import {validateManifest,TIMEBASE} from '@/lib/ai-first/manifest.mjs'
import {prepareTimelineProject} from '@/lib/ai-first/bridge-import.mjs'
import {addStudio,type SavedStudio} from '@/lib/editup/persistence'

type Editor=Pick<ReturnType<typeof useEditor>,'media'|'dims'|'fps'>
type Client=ReturnType<typeof createCloudClient>
type Result=Awaited<ReturnType<Client['render']>>
type Config=Awaited<ReturnType<Client['getPlanConfig']>>
const field='block w-full rounded-md border border-border bg-background px-2 py-1.5 text-[12px]'
const button='rounded-md border border-border px-3 py-1.5 text-[11px] font-medium disabled:opacity-50'
const errorMessage=(error:unknown)=>error instanceof Error?error.message:'Falha na edição em nuvem.'
async function client(){
  const supabase=cloudClient()
  if(!supabase)throw new Error('Autenticação da nuvem não configurada.')
  const {data,error}=await supabase.auth.getSession()
  if(error||!data.session?.access_token)throw new Error('Entre na sua conta para usar o motor em nuvem.')
  return createCloudClient({token:data.session.access_token})
}
function download(blob:Blob,name:string){
  const url=URL.createObjectURL(blob),a=document.createElement('a')
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30_000)
}

export function AIFirstCloud({ed}:{ed:Editor}){
  const sources=ed.media.filter(m=>m.kind==='video')
  const [mode,setMode]=useState<'brief'|'manifest'>('brief')
  const [selected,setSelected]=useState<string[]>(()=>sources.map(a=>a.id))
  const [manifest,setManifest]=useState<ReturnType<typeof validateManifest>|null>(null)
  const [links,setLinks]=useState<Map<string,string>>(new Map())
  const [brief,setBrief]=useState('')
  const [duration,setDuration]=useState('15')
  const [language,setLanguage]=useState('auto')
  const [config,setConfig]=useState<Config|null>(null)
  const [paid,setPaid]=useState(false)
  const [upload,setUpload]=useState(false)
  const [busy,setBusy]=useState(false)
  const [saving,setSaving]=useState(false)
  const [stage,setStage]=useState('')
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [done,setDone]=useState<{result:Result;files:Map<string,File>}|null>(null)
  const [videoUrl,setVideoUrl]=useState('')
  const run=useRef<AbortController|null>(null),preview=useRef(''),saveRun=useRef<AbortController|null>(null)
  useEffect(()=>()=>{run.current?.abort();saveRun.current?.abort();if(preview.current)URL.revokeObjectURL(preview.current)},[])
  function release(){
    if(preview.current)URL.revokeObjectURL(preview.current)
    preview.current='';setVideoUrl('');setDone(null)
  }
  async function configure(){
    if(run.current)return
    const controller=new AbortController();run.current=controller
    setBusy(true);setError('');setPaid(false);setConfig(null)
    try{setConfig(await (await client()).getPlanConfig(controller.signal))}
    catch(cause){if(!controller.signal.aborted)setError(errorMessage(cause))}
    finally{if(run.current===controller){run.current=null;setBusy(false)}}
  }
  const chosen=sources.filter(a=>selected.includes(a.id))
  const bytes=mode==='brief'?chosen.reduce((n,a)=>n+a.file.size,0):[...links.values()].reduce((n,id)=>n+(sources.find(a=>a.id===id)?.file.size??0),0)
  async function start(){
    if(run.current||!upload)return
    const controller=new AbortController();run.current=controller
    setBusy(true);setError('');setNotice('');setUpload(false);setPaid(false);release()
    try{
      const api=await client()
      let planned,files:Map<string,File>
      if(mode==='brief'){
        if(!paid||!config)throw new Error('Verifique o diretor e autorize as chamadas pagas.')
        const seconds=Number(duration),fps=ed.fps
        if(!Number.isFinite(seconds)||seconds<=0||seconds>600||Math.floor(seconds*fps)<1||!brief.trim())throw new Error('Briefing ou duração inválida.')
        setStage('Lendo áudio dos vídeos importados e criando transcrições…')
        const prepared=await buildCloudCandidates({assets:chosen,projectId:'cloud-'+crypto.randomUUID(),format:{width:ed.dims.w,height:ed.dims.h,fps},language,signal:controller.signal,
          transcribe:api.transcribe,onProgress:({asset,index,count,calls}:{asset:string;index:number;count:number;calls:number})=>setStage(`Transcrevendo ${asset} (${index}/${count}) · chamada ${calls}/8`)})
        files=prepared.files
        setStage('Diretor de IA selecionando e ordenando trechos…')
        const plan=await api.plan({manifest:prepared.manifest,segments:prepared.segments,brief,maxDurationTicks:Math.floor(seconds*fps)*TIMEBASE/fps,provider:config.provider,allowPaid:true,signal:controller.signal})
        planned=plan.manifest
      }else{
        if(!manifest)throw new Error('Selecione o manifesto.')
        files=new Map(manifest.assets.map((a:{id:string})=>[a.id,sources.find(x=>x.id===links.get(a.id))?.file]).filter((entry:[string,File|undefined]):entry is [string,File]=>!!entry[1]))
        planned=validateCloudFiles(manifest,files)
      }
      controller.signal.throwIfAborted()
      setStage('Enviando arquivos ao servidor e aguardando a renderização técnica…')
      const result=await api.render(planned,files,controller.signal)
      controller.signal.throwIfAborted()
      setDone({result,files});preview.current=URL.createObjectURL(result.video);setVideoUrl(preview.current)
      setStage('MP4 e timeline recebidos e verificados.')
    }catch(cause){
      setStage('')
      if(controller.signal.aborted)setNotice('A espera foi cancelada. Uma operação já enviada ao servidor pode continuar ou gerar cobrança.')
      else setError(errorMessage(cause))
    }finally{if(run.current===controller){run.current=null;setBusy(false)}}
  }
  async function saveReview(){
    if(!done||saveRun.current)return
    const controller=new AbortController();saveRun.current=controller
    setSaving(true);setError('');setNotice('')
    try{
      const data=await prepareTimelineProject(done.result.timeline,done.files,{signal:controller.signal})
      controller.signal.throwIfAborted()
      const row={...data,id:'bridge_'+crypto.randomUUID(),date:Date.now()} as SavedStudio
      await addStudio(row)
      setNotice('Projeto de revisão separado salvo. Abra-o em Projetos. Seu projeto atual permanece intacto.')
    }catch(cause){if(!controller.signal.aborted)setError(errorMessage(cause))}
    finally{if(saveRun.current===controller){saveRun.current=null;setSaving(false)}}
  }
  const disabled=busy||saving
  return <section className="space-y-3 rounded-lg border border-border p-3" aria-label="AutoEdit AI-first em nuvem">
    <div>
      <h3 className="text-[13px] font-semibold">Editar em nuvem</h3>
      <p className="mt-1 text-[11px] text-muted-foreground">Motor independente da timeline. Nesta fase, apenas cortes de vídeo com áudio vinculado, renderização técnica e revisão manual. Requer conta autorizada e aceita apenas vídeos pequenos (aprox. 3,65 MB no total); o suporte a vídeos maiores está em desenvolvimento.</p>
    </div>
    <div className="flex gap-2"><button type="button" aria-pressed={mode==='brief'} className={button+(mode==='brief'?' bg-accent':'')} disabled={disabled} onClick={()=>{setMode('brief');setUpload(false)}}>Briefing com IA</button><button type="button" aria-pressed={mode==='manifest'} className={button+(mode==='manifest'?' bg-accent':'')} disabled={disabled} onClick={()=>{setMode('manifest');setUpload(false)}}>Manifesto sem IA</button></div>
    {mode==='brief'?<>
      <div className="space-y-1 text-[11px]"><span>Vídeos importados para edição</span>
        {!sources.length&&<p className="text-muted-foreground">Importe vídeos na biblioteca primeiro.</p>}
        {sources.map(a=><label key={a.id} className="flex items-center gap-2"><input type="checkbox" checked={selected.includes(a.id)} disabled={disabled} onChange={e=>{setSelected(old=>e.target.checked?[...old,a.id]:old.filter(id=>id!==a.id));setUpload(false)}}/><span className="break-all">{a.name} · {(a.file.size/1e6).toFixed(2)} MB</span></label>)}
      </div>
      <label className="block space-y-1 text-[11px]"><span>Briefing de edição</span><textarea rows={3} className={field} disabled={disabled} value={brief} maxLength={4000} onChange={e=>setBrief(e.target.value)}/></label>
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <label className="space-y-1"><span>Tempo máximo (s)</span><input className={field} disabled={disabled} type="number" min={1} max={600} value={duration} onChange={e=>setDuration(e.target.value)}/></label>
        <label className="space-y-1"><span>Idioma da fala</span><select className={field} disabled={disabled} value={language} onChange={e=>setLanguage(e.target.value)}><option value="auto">Automático</option><option value="pt">Português</option><option value="en">Inglês</option><option value="es">Espanhol</option></select></label>
      </div>
      <button type="button" className={button} disabled={disabled} onClick={()=>void configure()}>{config?'Verificar diretor novamente':'Verificar diretor e autorização'}</button>
      {config&&<label className="flex gap-2 text-[11px]"><input type="checkbox" checked={paid} disabled={disabled} onChange={e=>setPaid(e.target.checked)}/><span>Autorizo até 8 chamadas pagas de transcrição de áudio à OpenAI e uma chamada paga ao diretor {config.provider} ({config.model}), que receberá o briefing e as transcrições com tempos. A IA não receberá os arquivos de vídeo nem revisará sua estética.</span></label>}
    </>:<>
      <label className="block space-y-1 text-[11px]"><span>Manifesto JSON com cortes já definidos</span><input type="file" accept=".json,application/json" disabled={disabled} onChange={async e=>{
        const file=e.currentTarget.files?.[0];setManifest(null);setLinks(new Map());setError('');setUpload(false)
        if(!file)return
        try{if(file.size>200_000)throw Error('Manifesto grande demais.');setManifest(validateManifest(JSON.parse(await file.text())))}
        catch(cause){setError(errorMessage(cause))}
      }}/></label>
      {manifest?.assets.map((asset:{id:string;path:string})=><label key={asset.id} className="block space-y-1 text-[11px]"><span>{asset.id} · {asset.path}</span><select className={field} value={links.get(asset.id)??''} disabled={disabled} onChange={e=>{setLinks(old=>new Map(old).set(asset.id,e.target.value));setUpload(false)}}><option value="">Selecione um original</option>{sources.filter(s=>s.file.name===asset.path).map(s=><option key={s.id} value={s.id}>{s.name} ({s.id})</option>)}</select></label>)}
    </>}
    <p className="text-[11px] text-muted-foreground">Arquivos selecionados: {(bytes/1e6).toFixed(2)} MB.</p>
    <label className="flex gap-2 text-[11px]"><input type="checkbox" checked={upload} disabled={disabled} onChange={e=>setUpload(e.target.checked)}/><span>Autorizo enviar os originais selecionados ao servidor EditUp para renderização. O vídeo final será baixado no navegador, sem modificar o projeto atual.</span></label>
    <div className="flex gap-2">
      <button type="button" className={button+' bg-primary text-primary-foreground'} disabled={disabled||!upload||bytes>CLOUD_INPUT_LIMIT||bytes<=0||(mode==='brief'? !paid||!config||!chosen.length||!brief.trim():!manifest||manifest.assets.some((a:{id:string})=>!links.get(a.id)))} onClick={()=>void start()}>Editar e renderizar na nuvem</button>
      {busy&&<button type="button" className={button} onClick={()=>run.current?.abort()}>Cancelar espera</button>}
    </div>
    {stage&&<p aria-live="polite" className="text-[11px] text-muted-foreground">{stage}</p>}
    {done&&<div className="space-y-2 rounded border border-border p-2 text-[11px]">
      <p>MP4 validado ({done.result.result.bytes/1e6<1?Math.round(done.result.result.bytes/1e3)+' KB':(done.result.result.bytes/1e6).toFixed(2)+' MB'}). Revisão estética humana ainda necessária. {done.result.result.needsVisualReview?'Validação técnica sinalizou revisão adicional.':''}</p>
      {videoUrl&&<video src={videoUrl} className="w-full max-h-64 rounded bg-black" controls playsInline/>}
      <div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={()=>download(done.result.video,'editup-cloud.mp4')}>Baixar MP4</button><button type="button" className={button} onClick={()=>download(new Blob([done.result.timelineText],{type:'application/json'}),'timeline.json')}>Baixar timeline</button><button type="button" className={button} disabled={disabled} onClick={()=>void saveReview()}>Criar projeto de revisão</button></div>
    </div>}
    {notice&&<p role="status" className="text-[11px] text-muted-foreground">{notice}</p>}
    {error&&<p role="alert" className="text-[11px] text-destructive break-words">{error}</p>}
  </section>
}
