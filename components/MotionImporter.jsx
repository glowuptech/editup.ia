'use client'
import {useEffect,useState} from 'react'
import {Sparkles,Play,Save,X} from 'lucide-react'
import {readTemplatePack} from '../lib/templates.mjs'

async function previewFrame(file){
  if(file.size>250*1024*1024)throw Error('Prévia maior que 250 MB.')
  if(file.type.startsWith('image/')){
    const image=await createImageBitmap(file)
    try{return {image:drawFrame(image)}}finally{image.close()}
  }
  if(!file.type.startsWith('video/'))throw Error('Use uma imagem ou vídeo como prévia.')
  const url=URL.createObjectURL(file)
  const video=document.createElement('video')
  try{
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Não foi possível ler a prévia.')),12000)
      video.onloadedmetadata=()=>{
        const target=Math.min(2,Math.max(0,(video.duration||0)*.12))
        if(target>0){video.currentTime=target;return}
      }
      video.onseeked=()=>{clearTimeout(timer);resolve()}
      video.onloadeddata=()=>{if(!video.duration){clearTimeout(timer);resolve()}}
      video.onerror=()=>{clearTimeout(timer);reject(Error('Formato da prévia não reproduzível.'))}
      video.muted=true;video.preload='auto';video.src=url
    })
    return {image:drawFrame(video),duration:video.duration}
  }finally{video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
}
function drawFrame(source){
  const w=source.videoWidth||source.width,h=source.videoHeight||source.height
  if(!w||!h)throw Error('Prévia sem imagem válida.')
  const scale=Math.min(1,560/w,360/h),canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale))
  canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height)
  return canvas.toDataURL('image/jpeg',.68)
}
const slug=name=>name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9_-]+/g,'-').replace(/^-|-$/g,'').slice(0,45)||'motion'

export default function MotionImporter({template,previewAsset,onClose,onInstall,onGenerate}){
  const [name,setName]=useState(template?.name||'')
  const [sourceCode,setSourceCode]=useState(template?.sourceCode||'')
  const [prompt,setPrompt]=useState(template?.prompt||'')
  const [previewData,setPreviewData]=useState(template?.previewData||'')
  const [previewUrl,setPreviewUrl]=useState('')
  const [previewFile,setPreviewFile]=useState(null)
  const [seconds,setSeconds]=useState(template?.seconds||5)
  const [error,setError]=useState('')
  useEffect(()=>{const key=e=>{if(e.key==='Escape')onClose()};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[onClose])
  useEffect(()=>()=>{if(previewUrl)URL.revokeObjectURL(previewUrl)},[previewUrl])
  async function loadFile(event,type){
    const file=event.target.files?.[0];event.target.value='';if(!file)return
    try{
      if(type==='preview'){
        const preview=await previewFrame(file)
        setPreviewData(preview.image)
        if(!template&&Number.isFinite(preview.duration)&&preview.duration>=.2&&preview.duration<=60)setSeconds(Math.round(preview.duration*10)/10)
        setPreviewFile(file.type.startsWith('video/')?{file,duration:preview.duration}:null)
        setPreviewUrl(file.type.startsWith('video/')?URL.createObjectURL(file):'')
        return
      }
      if(file.size>(120000))throw Error('Arquivo grande demais para este campo.')
      const value=await file.text()
      if(type==='code'){setSourceCode(value);if(!name)setName(file.name.replace(/\.[^.]+$/,''))}
      else setPrompt(value)
    }catch(cause){setError(cause.message)}
  }
  function draft(){
    return readTemplatePack({schemaVersion:2,templates:[{
      id:template?.id||slug(name)+'-'+crypto.randomUUID().slice(0,8),name:name.trim(),kind:'motion',
      text:(template?.text||name.trim()).slice(0,300),seconds:Number(seconds),sourceCode,prompt,
      previewData:previewData||undefined,previewAssetId:template?.previewAssetId
    }]})[0]
  }
  function install(){try{const value=draft();onInstall(value,previewFile);onClose()}catch(cause){setError(cause.message)}}
  function generate(){try{onGenerate(draft(),previewFile);onClose()}catch(cause){setError(cause.message)}}
  return <div className="motion-import-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}>
    <section className="motion-import-dialog" role="dialog" aria-modal="true" aria-label={template?'Inserir motion':'Importar motion'}>
      <header><div><strong>{template?'Gerar motion para este vídeo':'Adicionar referência de motion'}</strong><small>A IA adapta a referência ao vídeo selecionado na próxima etapa</small></div><button className="icon-btn" aria-label="Fechar" onClick={onClose}><X size={17}/></button></header>
      <div className="motion-import-body">
        <div className="motion-import-fields">
          <label>Nome do template<input value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>
          <div className="motion-import-row"><label>Duração em segundos<input type="number" min="0.2" max="60" step="0.1" value={seconds} onChange={e=>setSeconds(e.target.value)}/></label><label>Prévia (imagem ou vídeo)<input type="file" accept="image/*,video/*" onChange={e=>loadFile(e,'preview')}/></label></div>
          <label>Código Remotion (.tsx, .jsx, .js)<input type="file" aria-label="Arquivo de código Remotion" accept=".tsx,.jsx,.js,.txt" onChange={e=>loadFile(e,'code')}/><textarea aria-label="Código Remotion" rows={6} value={sourceCode} maxLength={120000} onChange={e=>setSourceCode(e.target.value)} placeholder="Cole o código ou escolha um arquivo"/></label>
          <label>Prompt sugerido (.txt)<input type="file" aria-label="Arquivo do prompt sugerido" accept=".txt,.md" onChange={e=>loadFile(e,'prompt')}/><textarea aria-label="Prompt sugerido" rows={4} value={prompt} maxLength={120000} onChange={e=>setPrompt(e.target.value)} placeholder="Como adaptar textos e elementos deste motion?"/></label>
        </div>
        <aside className="motion-import-preview">{previewUrl||previewAsset?.url?<video src={previewUrl||previewAsset.url} controls playsInline poster={previewData} aria-label="Vídeo de referência do motion"/>:previewData?<img src={previewData} alt="Prévia do motion importado"/>:<div className="motion-import-placeholder"><Play size={24}/><span>Adicione uma prévia visual</span></div>}<p>Este vídeo é uma referência visual. O código e o prompt serão analisados junto com a fala e quadros do vídeo que você está editando. Nenhum título genérico será inserido automaticamente.</p></aside>
      </div>
      {error&&<p className="motion-import-error" role="alert">{error}</p>}
      <footer><button className="btn" onClick={onClose}>Cancelar</button>{template?<button className="btn primary" onClick={generate}><Sparkles size={15}/> Analisar vídeo e gerar motion</button>:<button className="btn primary" onClick={install}><Save size={15}/> Salvar referência</button>}</footer>
    </section>
  </div>
}
