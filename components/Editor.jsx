'use client';
import dynamic from 'next/dynamic';
import {usePreview} from './usePreview';
import {Settings} from 'lucide-react'
import Projects from './Projects';
import Copilot from './Copilot';
import SubtitleImport from './SubtitleImport';
import ReferenceVideo from './ReferenceVideo';
import TimelineMedia from './TimelineMedia';
import EditingWorkflow,{WorkflowShortcuts} from './EditingWorkflow';
import {skillForPrompt,languageForPrompt} from '../lib/editing-skills.mjs';
import WorkspaceDivider from './WorkspaceDivider';
import {useWorkspaceLayout} from './useWorkspaceLayout';
import {hasAudioTrack} from '../lib/audio-track.mjs';
import {addSubtitles,exportSubtitles,maxSubtitleBytes,parseSrt} from '../lib/subtitles.mjs';
import {useEffect,useRef,useState} from 'react';
import {FPS,frames,sec,uid,format,duration,end,createProject,applyOperation,activeClip,activeClips,trackOf,getProps,nextPosition,getRenderCode} from '../lib/timeline.mjs';
import {templates,captions,readTemplatePack} from '../lib/templates.mjs';
import {parseCommand} from '../lib/assistant.mjs';

const SettingsDialog = dynamic(()=>import('./SettingsDialog'), {ssr:false})
const Dropbox = dynamic(()=>import('./Dropbox'), {ssr:false})
const curves={'ease-in-out':'M10 49 C68 49 146 9 210 9',linear:'M10 49 L210 9','ease-out':'M10 49 C62 12 133 9 210 9','ease-in':'M10 49 C108 49 166 39 210 9'};
const sizes={'9:16':'1080 × 1920','16:9':'1920 × 1080','1:1':'1080 × 1080'};
function fileMetadata(file,url,kind){if(kind==='image')return Promise.resolve(5);return new Promise((resolve,reject)=>{const m=document.createElement(kind==='audio'?'audio':'video');let timer=setTimeout(()=>{m.removeAttribute('src');reject(Error('Tempo limite ao ler '+file.name))},12000);m.preload='metadata';m.onloadedmetadata=()=>{clearTimeout(timer);const d=m.duration;m.removeAttribute('src');Number.isFinite(d)&&d>0?resolve(d):reject(Error('Duração inválida em '+file.name))};m.onerror=()=>{clearTimeout(timer);reject(Error('Formato não reproduzível: '+file.name))};m.src=url})}
const download=(data,name)=>{const url=URL.createObjectURL(data);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)};
export default function Editor(){
 const layout=useWorkspaceLayout()
 const [project,setProject]=useState(()=>createProject()),[assets,setAssets]=useState([]),[tab,setTab]=useState('media'),[q,setQ]=useState(''),[selected,setSelected]=useState(null),[at,setAt]=useState(0),[playing,setPlaying]=useState(false),[zoom,setZoom]=useState(100),[toast,setToast]=useState(''),[chat,setChat]=useState(''),[messages,setMessages]=useState([]),[modal,setModal]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[cc,setCc]=useState(true),[installed,setInstalled]=useState([]);
 const history=useRef([]),original=useRef([]),fileInput=useRef(null),packInput=useRef(null),stage=useRef(null),last=useRef(null),msgbox=useRef(null);
 const [targets,setTargets]=useState({})
 const empty=project.clips.length===0,total=duration(project)
 const clip=project.clips.find(c=>c.id===selected),prop=getProps(clip),clipTrack=trackOf(project,clip?.track)
 const visuals=activeClips(project,'video',at),motions=activeClips(project,'motion',at)
 const sounds=activeClips(project,'audio',at),caption=activeClip(project,'caption',at)
 const v=visuals[0],media=assets.find(x=>x.id===v?.assetId)
 const insertionTrack=type=>project.tracks.find(track=>track.type===type&&track.id===targets[type]) ||
   project.tracks.find(track=>track.type===type&&!track.lock) || project.tracks.find(track=>track.type===type)
 function inform(t){setToast(t)}
 const preview=usePreview(media,inform,()=>setPlaying(false))
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(''),3500);return()=>clearTimeout(t)},[toast]);
 useEffect(()=>{if(msgbox.current)msgbox.current.scrollTop=msgbox.current.scrollHeight},[messages]);
 useEffect(()=>()=>original.current.forEach(URL.revokeObjectURL),[]);
 const projectRef=useRef(project)
 projectRef.current=project
 function commit(op){try{const current=projectRef.current;const next=applyOperation(current,op);history.current.push(current);projectRef.current=next;setProject(next);return next}catch(e){inform(e.message);return false}}
 function undo(){if(!history.current.length)return inform('Nenhuma alteração para desfazer.');setPlaying(false);const p=history.current.pop();setProject(p);setAt(x=>Math.min(x,duration(p)-1));inform('Alteração desfeita.')}
 const [subtitleDraft,setSubtitleDraft]=useState(null)
 const subtitleInput=useRef(null)
 async function reviewSubtitles(file) {
   if (!file) return
   try {
     if (file.size>maxSubtitleBytes) throw Error('Arquivo SRT maior que 2 MiB.')
     const cues=parseSrt(await file.text())
     const draft={cues,project}
     try { draft.next=addSubtitles(project,cues) }
     catch(error) { draft.error=error.message }
     setPlaying(false)
     setSubtitleDraft(draft)
   } catch(error) { inform(error.message) }
 }
 function insertSubtitles() {
   if (!subtitleDraft?.next || subtitleDraft.project!==project) return
   history.current.push(project)
   setProject(subtitleDraft.next)
   setSubtitleDraft(null)
   setCc(true)
   inform('Legendas inseridas. Use Desfazer para remover a importação.')
 }
 function saveSubtitles(format) {
   const name=project.name.replace(/[^\p{L}\p{N} _-]/gu,'_').trim() || 'legendas'
   const type=format==='vtt'?'text/vtt;charset=utf-8':'text/plain;charset=utf-8'
   download(new Blob([exportSubtitles(project,format)],{type}),name+'.'+format)
 }
 const [referenceOpen,setReferenceOpen]=useState(false)
 const [workflow,setWorkflow]=useState(null)
 function openWorkflow(id,language) {
   setPlaying(false)
   setWorkflow({id,language})
 }
 function applyWorkflow(base,next,mapFrame) {
   if (projectRef.current!==base) return false
   history.current.push(base)
   projectRef.current=next
   setProject(next)
   setAt(frame=>mapFrame(frame))
   setCc(true)
   setWorkflow(null)
   inform('Etapa aplicada. Use Desfazer para voltar à sequência anterior.')
   return true
 }
 const [settingsOpen,setSettingsOpen]=useState(false)
 const [gptMode,setGptMode]=useState(false)
 const [warning,setWarning]=useState(false)
 const [projectsOpen,showProjects]=useState(false)
 const [startCloud,setStartCloud]=useState(false)
 function openProjects(cloud){
   setStartCloud(cloud)
   setPlaying(false)
   showProjects(true)
 }
 async function importDropbox(file,source){
   setImporting(n=>n+1)
   try {await importFiles([file],source)}
   finally {setImporting(n=>n-1)}
 }
 const [importing,setImporting]=useState(0)
 function openSession(data){
   preview.clear()
   const restored=data.assets.map(asset=>({...asset,url:URL.createObjectURL(asset.file)}))
   original.current.forEach(URL.revokeObjectURL)
   original.current=restored.map(asset=>asset.url)
   history.current=[]
   setAssets(restored)
   setPlaying(false)
   setProject(data.project)
   setAt(data.at)
   setSelected(data.selected)
   setTargets({})
   setInstalled(data.installed)
   setTab('media')
   setQ('')
   setChat('')
   setMessages([])
   setGptMode(false)
   setSubtitleDraft(null)
   showProjects(false)
 }
 function reset(){
   if(confirm('Iniciar um projeto vazio? Alterações não salvas serão perdidas.'))
     openSession({project:createProject(false),assets:[],at:0,selected:null,installed})
 }
 function seek(f){if(empty)return;setAt(Math.max(0,Math.min(total-1,Math.round(f))))}
 useEffect(()=>{if(!playing)return;let token;last.current=null;let frac=0;const tick=(now)=>{if(last.current!==null){frac+=Math.min(100,now-last.current)*FPS/1000;const step=Math.floor(frac);frac-=step;if(step)setAt(f=>{if(f+step>=total){setPlaying(false);return total-1}return f+step})}last.current=now;token=requestAnimationFrame(tick)};token=requestAnimationFrame(tick);return()=>cancelAnimationFrame(token)},[playing,total]);
 useEffect(()=>{if(empty)setPlaying(false);setAt(f=>empty?0:Math.min(f,total-1))},[total,empty]);
 async function addAsset(asset) {
   const track=insertionTrack(asset.kind==='audio'?'audio':'video').id
   const projectId=project.id
   if(asset.kind==='video'&&asset.hasAudio===undefined) {
     // Older versions did not record audio metadata.
     asset={...asset,hasAudio:await hasAudioTrack(asset.file).catch(()=>undefined)}
     setAssets(old=>old.map(item=>item.id===asset.id?{...item,hasAudio:asset.hasAudio}:item))
   }
   try {
     const current=projectRef.current
     if(current.id!==projectId)return
     const next=applyOperation(current,{type:'insertMedia',asset,track})
     const inserted=next.clips[current.clips.length]
     history.current.push(current)
     projectRef.current=next
     setProject(next)
     setSelected(inserted.id)
     setAt(inserted.start)
     inform(inserted.audioSeparated?'Vídeo e áudio inseridos em faixas vinculadas.':'Mídia inserida na sequência.')
   } catch(error) {inform(error.message)}
 }
 async function importFiles(files,source){
   for(const file of files){
     const kind=file.type.split('/')[0]
     if(!['video','audio','image'].includes(kind)){inform('Formato não suportado: '+file.name);continue}
     const url=URL.createObjectURL(file)
     try {
       const duration=await fileMetadata(file,url,kind)
       const hasAudio=kind==='video'?await hasAudioTrack(file).catch(()=>undefined):undefined
       const asset={id:uid(),name:file.name,kind,duration,url,file,source,hasAudio}
       original.current.push(url)
       setAssets(old=>[...old,asset])
       inform('Mídia importada. Clique nela para adicionar à timeline.')
     } catch(error){URL.revokeObjectURL(url);inform(error.message)}
   }
   setTab(files.length && files.every(file=>file.type.startsWith('audio/'))?'audio':'media')
   setQ('')
 }
 function addTemplate(t){
   const track=insertionTrack(t.kind==='caption'?'caption':'motion').id
   const length=frames(t.seconds)
   const start=project.clips.some(c=>c.track===track&&c.start<at+length&&end(c)>at)?nextPosition(project,track):at
   const c={id:uid(),track,start,sourceIn:0,length,name:t.name,assetId:null,templateId:t.id,props:{text:t.text}}
   if(!commit({type:'add',clip:c}))return false
   setSelected(c.id)
   setAt(start)
   inform('Template adicionado.')
   return true
 }
 function createTrack(type) {
   const old=new Set(project.tracks.map(track=>track.id))
   const next=commit({type:'addTrack',trackType:type})
   if(next)setTargets(targets=>({...targets,[type]:next.tracks.find(track=>!old.has(track.id)).id}))
 }
 function send(text){if(!text.trim())return;setChat('');const skill=skillForPrompt(text);if(skill){openWorkflow(skill,languageForPrompt(text));return}const res=parseCommand(text,selected,at);let success=true;if(res.op)success=commit(res.op);if(res.template)success=addTemplate([...templates,...captions,...installed].find(t=>t.id===res.template));setMessages(old=>[...old,{role:'user',text},{role:'assistant',text:success?res.message:'Não consegui aplicar a alteração. Verifique o clipe selecionado, o cursor e a faixa.'}])}
 function property(key,value){if(clip)commit({type:'props',id:clip.id,props:{[key]:value}})}
 function exportJson(){const data={schemaVersion:1,project,assets:assets.map(({id,name,kind,duration,source})=>({id,name,kind,duration,source}))};download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'editup-projeto.json')}
 async function exportMP4(){setBusy(true);setError('');try{const body=new FormData();body.append('project',JSON.stringify(project));for(const asset of assets.filter(a=>project.clips.some(c=>c.assetId===a.id)))body.append(asset.id,asset.file);const response=await fetch('/api/export',{method:'POST',body});if(response.status===413)throw Error('O MP4 ultrapassa o limite do servidor local. Salve o projeto e os originais em Projetos → Nuvem.');if(!response.ok)throw Error((await response.json().catch(()=>({}))).error||'Falha na exportação.');download(await response.blob(),'editup-edicao.mp4');setModal(false);inform('MP4 exportado.')}catch(e){setError(e.message)}finally{setBusy(false)}}
 const mediaList=tab==='dropbox'?[]:tab==='media'?assets.filter(x=>x.kind!=='audio'):tab==='audio'?assets.filter(x=>x.kind==='audio'):tab==='motion'?[...templates,...installed.filter(t=>t.kind==='motion')]:[...captions,...installed.filter(t=>t.kind==='caption')];const filtered=mediaList.filter(x=>x.name.toLowerCase().includes(q.toLowerCase()));
 const transform=(p)=>({transform:'translateX('+p.posX+'%) scale('+p.scale/100+')',opacity:p.opacity/100,filter:'blur('+p.blur+'px)'});
 const mediaFit=props=>props.fit==='auto' ? project.mediaFit || 'contain' : props.fit
 const mediaStyle=props=>({...transform(props),objectFit:mediaFit(props),objectPosition:props.cropX+'% '+props.cropY+'%'})
 const demoText=at<frames(14)?'O futuro da edição é seu.':at<frames(28)?'Crie mais. Edite melhor.':'Transforme ideias em histórias.';
 return <div className="app" ref={layout.app} style={layout.style}>
 <header className="header"><div className="brand"><span className="mark" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16"><path d="M4 1v14l11-7z" fill="currentColor"/></svg></span><span>EditUp<span style={{color:'var(--accent)',fontSize:12,letterSpacing:0}}>.IA</span></span></div><div className="sep"/><div className="project"><strong>{project.name}</strong><small>Sequência principal / {project.aspect}</small></div><button className="btn" disabled={!!importing} onClick={()=>openProjects(false)}>Projetos</button>
 {projectsOpen && <Projects startCloud={startCloud} session={{project,assets,installed,at,selected}}
   onClose={()=>showProjects(false)} onOpen={openSession}
   onSaved={(name,cloud)=>{setProject({...project,name});showProjects(false);inform(cloud?'Versão salva na nuvem.':'Versão salva neste navegador.')}}/>}<div className="spacer"/>
 <button className={'settings-trigger'+(warning?' attention':'')} aria-label="Configurações" aria-haspopup="dialog"
   title={warning?'Configurações · avisos pendentes':'Configurações'} onClick={()=>{setPlaying(false);setSettingsOpen(true)}}>
   <Settings size={18} aria-hidden="true"/>
 </button>
 {referenceOpen&&<ReferenceVideo onClose={()=>setReferenceOpen(false)}/>}
 {workflow&&<EditingWorkflow initial={workflow} {...{project,assets}} onClose={()=>setWorkflow(null)} onApply={applyWorkflow}/>}
 {settingsOpen&&<SettingsDialog onClose={()=>setSettingsOpen(false)} onWarning={setWarning}
   openCloud={()=>{setSettingsOpen(false);openProjects(true)}}/>}
 <button className="btn" onClick={undo}>↶ Desfazer</button><button className="btn" disabled={!!importing} onClick={reset}>＋ Novo</button><button className="btn primary" disabled={empty && !assets.length} onClick={()=>{setModal(true);setError('')}}><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 13 13 3M4 3h9v9"/></svg>Exportar</button></header>
 <main className="workspace">
 {subtitleDraft&&<SubtitleImport draft={subtitleDraft}
   error={subtitleDraft.project!==project?'A sequência mudou. Abra o arquivo novamente.':subtitleDraft.error}
   onApply={insertSubtitles} onClose={()=>setSubtitleDraft(null)}/>}
 <section className="library"><div className="pane-head"><strong>Biblioteca</strong><button onClick={()=>fileInput.current.click()}>＋ Importar</button><input ref={fileInput} hidden type="file" multiple accept="video/*,audio/*,image/*" onChange={e=>{setImporting(n=>n+1);importFiles([...e.target.files]).finally(()=>setImporting(n=>n-1));e.target.value=''}}/></div><div className="tabs">{[['media','Mídia'],['motion','Motions'],['text','Texto'],['audio','Áudio'],['dropbox','Dropbox']].map(([id,label])=><button key={id} className={tab===id?'active':''} onClick={()=>setTab(id)}>{label}</button>)}</div><input className="search" aria-label="Buscar na biblioteca" placeholder="⌕ Buscar na biblioteca" value={q} onChange={e=>setQ(e.target.value)}/>{tab==='dropbox'?<Dropbox openSettings={()=>{setPlaying(false);setSettingsOpen(true)}} onImport={importDropbox} openCloud={()=>openProjects(true)} query={q}/>:<div className="library-list"><div className="section-label"><span>{tab==='motion'?'Templates locais':'Do projeto'}</span><span>{filtered.length} itens</span></div>{tab==='text'&&<div className="subtitle-tools">
   <button className="btn" onClick={()=>subtitleInput.current.click()}>Importar SRT</button>
   <input hidden ref={subtitleInput} type="file" accept=".srt" onChange={event=>{
     const [file]=event.target.files
     event.target.value=''
     reviewSubtitles(file)
   }}/>
   <button className="btn" disabled={!project.clips.some(c=>c.track==='caption')} onClick={()=>saveSubtitles('srt')}>Baixar SRT</button>
   <button className="btn" disabled={!project.clips.some(c=>c.track==='caption')} onClick={()=>saveSubtitles('vtt')}>Baixar VTT</button>
 </div>}<div className="cards">{filtered.map(x=><button key={x.id} className="asset" onClick={()=>x.url?addAsset(x):addTemplate(x)}><div className={'thumb '+(x.style||'th6')}>{x.kind==='image'?<img src={x.url} alt=""/>:x.kind==='video'?<video src={x.url} muted preload="metadata"/>:x.kind==='audio'?'♫':x.thumb}<span className="stamp">＋</span></div><div className="meta"><strong>{x.name}</strong>{x.source?.provider==='dropbox'&&<small title={x.source.rev}>Dropbox · cópia</small>}<small>{x.url?format(frames(x.duration)).slice(3):'Template · '+x.seconds+'s'}</small></div></button>)}</div>{!filtered.length&&<div className="empty">{'Importe arquivos locais para começar. Clique na mídia para inserir na timeline.'}</div>}{tab==='motion'&&<button className="btn add-lib" onClick={()=>{setPlaying(false);setReferenceOpen(true)}}>Vídeo → Template</button>}<button className="btn add-lib" onClick={()=>packInput.current.click()}>＋ Instalar template JSON</button><input ref={packInput} hidden type="file" accept=".json,application/json" onChange={async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{if(f.size>1024*1024)throw Error('Pacote maior que 1 MB.');const list=readTemplatePack(JSON.parse(await f.text()));setInstalled(old=>[...old,...list.filter(t=>![...templates,...captions,...old].some(x=>x.id===t.id))]);setTab('motion');inform('Pacote declarativo instalado nesta sessão.')}catch(err){inform(err.message)}}}/></div>}<div className="library-bottom"><span className="avatar" aria-hidden="true">▤</span><div><strong style={{color:'#e6ebf1'}}>Arquivos locais</strong><br/><small>{assets.length} {assets.length===1?"arquivo":"arquivos"} na biblioteca</small></div></div></section>
 <section className="assistant"><div className="pane-head"><div className="assist-title"><span className="spark">✦</span><strong>Copiloto de edição</strong></div><button aria-label="Limpar chat" onClick={()=>{setMessages([]);setGptMode(false)}}>＋</button></div><div className="assistant-tabs"><button className={gptMode?'':'active'} aria-pressed={!gptMode} onClick={()=>setGptMode(false)}>Chat local</button><button className={gptMode?'active':''} aria-pressed={gptMode} onClick={()=>{setPlaying(false);setGptMode(true)}}>GPT · OpenAI</button></div>{gptMode?<Copilot {...{project,clip,at,commit,openWorkflow}} asset={assets.find(item=>item.id===clip?.assetId)} openSettings={()=>{setPlaying(false);setSettingsOpen(true)}}/>:<><div ref={msgbox} className="messages"><div className="context">◎ {project.aspect} · {clip?.name||'Sem seleção'}</div>{!messages.length&&<p className="chat-hint">Escolha uma etapa abaixo ou digite um ajuste, como “formato vertical”.</p>}{messages.map((x,i)=><div key={i} className={'msg '+(x.role==='user'?'user':'assistant-msg')}><div className="sender">{x.role==='user'?'VOCÊ':'✦ EditUp.IA'}</div><div className="bubble">{x.text}</div></div>)}</div><div className="composer"><WorkflowShortcuts openWorkflow={openWorkflow}/><div className="chat-entry"><textarea value={chat} placeholder="O que você quer editar?" aria-label="Comando de edição" onChange={e=>setChat(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send(chat)}}}/><button className="send" onClick={()=>send(chat)} aria-label="Enviar">↑</button></div><small>Chat local · comandos e etapas</small></div></>}</section>
 <section className="effects-panel"><div className="pane-head"><strong>Ajustes manuais</strong><button disabled={!clip} onClick={()=>commit({type:'props',id:clip.id,props:{text:'',scale:100,opacity:100,blur:0,posX:0,cropX:50,cropY:50,fit:'auto',color:'#3d7d62',easing:'ease-in-out',volume:100}})}>↺</button></div><div className="inspector"><h4>{clip?.name||'Nenhum clipe selecionado'}</h4>{clip?<><div className="effect-summary"><span className="kind">{project.tracks.find(t=>t.id===clip.track)?.name}</span><small>{format(clip.start).slice(3)} — {format(end(clip)).slice(3)}</small></div><div className="effect-group"><div className="effect-subtitle">Tempo</div><label>Faixa
   <select aria-label="Faixa do clipe" value={clip.track} onChange={e=>commit({type:'moveTrack',id:clip.id,track:e.target.value})}>
     {project.tracks.filter(track=>track.type===clipTrack?.type).map(track=><option key={track.id} value={track.id} disabled={track.lock}>{track.name}</option>)}
   </select>
 </label>
 {clip.linkId&&<button className="btn" onClick={()=>commit({type:'unlink',id:clip.id})}>Desvincular áudio e vídeo</button>}
<label><span>Posição (s)</span><input key={clip.id+'-'+clip.start} className="number" type="number" min="0" step=".1" defaultValue={sec(clip.start).toFixed(2)} onBlur={e=>commit({type:'move',id:clip.id,start:frames(Number(e.target.value))})}/></label>{assets.some(x=>x.id===clip.assetId)&&<><label><span>Entrada (s)</span><input key={clip.id+'-in-'+clip.sourceIn} className="number" type="number" min="0" step=".1" defaultValue={sec(clip.sourceIn).toFixed(2)} onBlur={e=>commit({type:'trim',id:clip.id,sourceIn:frames(Number(e.target.value)),length:clip.length,maxSource:frames(assets.find(x=>x.id===clip.assetId).duration)})}/></label><label><span>Duração (s)</span><input key={clip.id+'-len-'+clip.length} className="number" type="number" min=".033" step=".1" defaultValue={sec(clip.length).toFixed(2)} onBlur={e=>commit({type:'trim',id:clip.id,sourceIn:clip.sourceIn,length:frames(Number(e.target.value)),maxSource:frames(assets.find(x=>x.id===clip.assetId).duration)})}/></label></>}</div><div className="effect-group"><div className="effect-subtitle">Composição</div>{clipTrack?.type==='video'&&<>
  <label>Enquadramento
    <select aria-label="Enquadramento" value={prop.fit} onChange={e=>property('fit',e.target.value)}>
      <option value="auto">Automático ({project.mediaFit==='cover'?'preencher':'mostrar inteiro'})</option>
      <option value="cover">Preencher quadro</option>
      <option value="contain">Mostrar inteiro</option>
    </select>
  </label>
  {mediaFit(prop)==='cover'&&[['Recorte horizontal','cropX'],['Recorte vertical','cropY']].map(([label,key])=><label key={key}>{label}
    <input type="range" min="0" max="100" value={prop[key]} aria-label={label}
      onChange={e=>property(key,Number(e.target.value))}/><output>{prop[key]}%</output>
  </label>)}
</>}<label>Texto{clipTrack?.type==='caption'?<textarea rows={3} maxLength={1000} value={prop.text} onChange={e=>property('text',e.target.value)}/>:<input type="text" value={prop.text} onChange={e=>property('text',e.target.value)}/>}</label>{[['Escala','scale',70,140,'%'],['Opacidade','opacity',20,100,'%'],['Desfoque','blur',0,12,' px'],['Posição X','posX',-25,25,'%'],['Volume','volume',0,100,'%']].filter(([,key])=>clipTrack?.type==='audio'?key==='volume':key!=='volume'||!clip.audioSeparated).map(([name,key,min,max,unit])=><label key={key}>{name}<input type="range" min={min} max={max} value={prop[key]} aria-label={name} onChange={e=>property(key,Number(e.target.value))}/><output>{prop[key]}{unit}</output></label>)}<label>Cor <input type="color" value={prop.color} onChange={e=>property('color',e.target.value)}/></label></div><div className="effect-group"><div className="effect-subtitle">Curva <select value={prop.easing} onChange={e=>property('easing',e.target.value)}><option value="ease-in-out">Suave</option><option value="linear">Linear</option><option value="ease-out">Desaceleração</option><option value="ease-in">Aceleração</option></select></div><svg className="curve" viewBox="0 0 220 58"><path d="M0 14H220 M0 29H220 M0 44H220 M55 0V58 M110 0V58 M165 0V58" stroke="#2d3542" fill="none"/><path d={curves[prop.easing]} stroke="#a6e9cf" strokeWidth="2" fill="none"/></svg></div></>:<p className="empty">Selecione um clipe para editar suas propriedades.</p>}</div><section className="code-pane"><div className="code-head"><strong><span style={{color:'#b6a0ed'}}>&lt;/&gt;</span> Código da cena <span className="live">● AO VIVO</span></strong><button onClick={()=>navigator.clipboard.writeText(getRenderCode(project,clip)).then(()=>inform('Código copiado.')).catch(()=>inform('Não foi possível copiar.'))}>Copiar</button></div><pre className="code-block">{getRenderCode(project,clip)}</pre><div className="code-note">Representação da composição · Remotion futuro</div></section></section>
 <section className="monitor"><div className="monitorbar"><strong>Monitor de programa</strong><div className="monitor-controls"><span className="toolbar-optional">{sizes[project.aspect]}</span><select aria-label="Proporção" value={project.aspect} onChange={e=>commit({type:'aspect',value:e.target.value})}>{Object.keys(sizes).map(x=><option key={x}>{x}</option>)}</select>{preview.label?<button className="preview-toggle" onClick={preview.toggle} title="A prévia leve é temporária. Salvar e exportar usa o arquivo original.">{preview.label}</button>:<span className="mini-status">Prévia local</span>}</div></div><div className="stage-space"><div className="stage" ref={stage} data-aspect={project.aspect} style={{background:'#0b0e11'}}>
 {[...visuals].reverse().map(layer=>{
   const asset=assets.find(item=>item.id===layer.assetId),props=getProps(layer)
   const url=layer.id===v?.id?preview.url:asset?.url
   if(asset?.kind==='video')return <TimelineMedia key={layer.id+url} clip={layer} frame={at} playing={playing}
     src={url} style={mediaStyle(props)} onError={()=>{if(layer.id===v?.id&&preview.active){preview.clear();inform('A prévia falhou. Usando o original.')}}}/>
   if(asset?.kind==='image')return <img key={layer.id} src={asset.url} alt={asset.name} style={mediaStyle(props)}/>
   if(layer.assetId==='demo')return <div key={layer.id} className="visual" style={transform(props)}><div className="orb"/><div className="orb2"/><div className="hero">{demoText}</div></div>
   return null
 })}
 {empty&&<div className="start-edit">
   <svg width="40" height="40" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <rect x="3" y="6" width="26" height="20" rx="4"/><path d="M13 12v8l7-4z" strokeLinejoin="round"/>
   </svg>
   <strong>{assets.length?'Escolha uma mídia':'Comece sua edição'}</strong>
   {assets.length?<small>Clique em um arquivo da biblioteca para inseri-lo na timeline.</small>:
   <button className="btn primary" onClick={()=>fileInput.current.click()}>＋ Importar mídia</button>}
 </div>}
 {[...motions].reverse().map(layer=>{
   const props=getProps(layer)
   return <div key={layer.id} className="motion-layer" style={transform(props)}><div className="hero" style={{color:props.color,background:'#ffffffaa',padding:'5%',borderRadius:8}}>{props.text||layer.name}</div></div>
 })}
 {cc&&caption&&<div className="caption-overlay" style={{display:'block'}}>{getProps(caption).text||caption.name}</div>}{sounds.map(layer=>{
   const asset=assets.find(item=>item.id===layer.assetId)
   return asset&&<TimelineMedia key={layer.id} clip={layer} src={asset.url} frame={at} playing={playing} audioOnly/>
 })}
 </div></div><div className="transport"><div className="mono time">{format(at)} <small>/ {format(empty?0:total)}</small></div><div className="controls"><button className="icon-btn" aria-label="Início" onClick={()=>seek(0)}><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="M1 1h2v10H1zM11 1v10L3 6z"/></svg></button><button className="icon-btn" aria-label="Voltar" onClick={()=>seek(at-FPS)}>‹</button><button className="play" disabled={empty} aria-label={playing?'Pausar':'Reproduzir'} onClick={()=>{if(at>=total-1)seek(0);setPlaying(x=>!x)}}><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d={playing?'M2 1h3v10H2zM7 1h3v10H7z':'M2 1v10l9-5z'}/></svg></button><button className="icon-btn" aria-label="Avançar" onClick={()=>seek(at+FPS)}>›</button><button className="icon-btn" aria-label="Fim" onClick={()=>seek(total-1)}><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="M9 1h2v10H9zM1 1v10l8-5z"/></svg></button></div><button className={'icon-btn '+(cc?'active':'')} onClick={()=>setCc(x=>!x)}>CC</button><button className="icon-btn" onClick={()=>stage.current?.requestFullscreen?.().catch(()=>inform('Tela cheia indisponível.'))}>⛶</button></div></section>
 </main>
 {['Biblioteca e copiloto','Copiloto e ajustes manuais','Ajustes e monitor','Altura da timeline'].map((label,index)=>
   <WorkspaceDivider key={label} {...{index,label,layout}}/>)}
 <section className="timeline"><div className="timeline-toolbar"><strong>Timeline</strong><button className="tool active" onClick={()=>inform('Clique em um clipe para selecionar.')}>⌖ Seleção</button><button className="tool" disabled={!clip} onClick={()=>commit({type:'split',id:selected,at})}>✂ Dividir</button><button className="tool" disabled={!clip} onClick={()=>commit({type:'delete',id:selected})}>⌫ Excluir</button><span className="vsep"/><button className="tool" aria-label="Desfazer timeline" onClick={undo}>↶</button>
 <select className="track-add" aria-label="Adicionar faixa" value="" onChange={e=>{if(e.target.value)createTrack(e.target.value)}}>
   <option value="">＋ Faixa</option><option value="video">Vídeo</option><option value="audio">Áudio</option><option value="motion">Motion / efeitos</option>
 </select><div className="spacer"/><span className="toolbar-optional" style={{fontSize:10,color:'var(--muted)'}}>Zoom</span><input className="slider" type="range" min="100" max="300" value={zoom} aria-label="Zoom timeline" onChange={e=>setZoom(Number(e.target.value))}/></div><div className="timeline-main"><div className="tracklabels"><div className="rulerlabel mono">SEQUÊNCIA</div>{project.tracks.map(t=><div className="tracklabel" key={t.id}><span className="dot" style={{background:t.color}}/><button className={'track-target '+(insertionTrack(t.type)?.id===t.id?'active':'')}
 aria-label={'Inserir em '+t.name} aria-pressed={insertionTrack(t.type)?.id===t.id}
 onClick={()=>setTargets(old=>({...old,[t.type]:t.id}))}>{t.name}</button><button className="mute" aria-label={'Ocultar '+t.name} onClick={()=>commit({type:'track',id:t.id,key:'mute'})}>{t.mute?'⊘':'◉'}</button><button className="lock" aria-label={'Bloquear '+t.name} onClick={()=>commit({type:'track',id:t.id,key:'lock'})}>{t.lock?'🔒':'♙'}</button></div>)}</div><div className="timeline-scroll"><div className="timegrid" style={{width:zoom+'%'}}><div className="ruler mono" onClick={e=>{let r=e.currentTarget.getBoundingClientRect();seek((e.clientX-r.left)/r.width*total)}}>{Array.from({length:empty?1:10},(_,i)=><span key={i}>{format(Math.round(total*i/9)).slice(3)}</span>)}</div>{project.tracks.map(t=><div key={t.id} className="track" style={{opacity:t.mute?.35:1}} onClick={e=>{let r=e.currentTarget.getBoundingClientRect();seek((e.clientX-r.left)/r.width*total)}}>{project.clips.filter(c=>c.track===t.id).map(c=><button key={c.id} className={'clip '+t.type+(selected===c.id?' selected':clip?.linkId&&clip.linkId===c.linkId?' linked':'')} style={{left:100*c.start/total+'%',width:'calc('+100*c.length/total+'% - 3px)'}} onClick={e=>{e.stopPropagation();setSelected(c.id);seek(c.start)}}>{t.type==='video'&&<span className="filmstrip"/>}<span className="clabel">{c.name}</span>{t.type==='video'&&<small>{sec(c.length).toFixed(1)}s</small>}</button>)}</div>)}<div className="playhead" style={{left:100*at/total+'%'}}/></div></div></div></section>
 <footer className="status"><span><span className="online">●</span> Edição não destrutiva</span><span>{FPS} fps · {project.aspect} · {format(empty?0:total)}</span><span>EditUp.IA / v0.2</span></footer>
 {toast&&<div className="toast" style={{display:'block'}} role="status">{toast}</div>}
 {modal&&<div className="modal open"><div className="dialog"><button className="close icon-btn" disabled={busy} onClick={()=>setModal(false)}>×</button><h2>Exportar sequência</h2><p>JSON preserva os dados do projeto (sem arquivos originais). MP4 local exporta cortes de uma faixa de vídeo com áudio vinculado, sem mixagem independente, sobreposições ou lacunas. O envio de originais ao Blob não aumenta o limite deste exportador local.</p>{error&&<p className="error" role="alert">{error}</p>}<button className="btn" disabled={busy} onClick={exportJson}>Baixar projeto JSON</button><button className="btn primary" disabled={busy} onClick={exportMP4}>{busy?'Exportando…':'Exportar MP4 (cortes)'}</button></div></div>}
 </div>
}
