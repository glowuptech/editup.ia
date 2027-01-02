// Approved motion compiler for the existing Remotion renderer.
// Model output is data only. The code is read from the local trusted catalogue,
// checked against a reviewed SHA-256 pin, and validated via the legacy canvas contract.
import {createHash} from 'node:crypto'
import {Buffer} from 'node:buffer'
import {stat} from 'node:fs/promises'
import path from 'node:path'
import {readTemplate} from '../../templates/registry.mjs'
import {compile,renderAt,validate as validateComposition} from '../../composition/sandbox.mjs'
import {makeProps} from '../../engine/defaults.mjs'
import {compileForBrowser} from '../../composition/browser.mjs'
import {APPROVED_TEMPLATE_PINS} from './approved-template-pins.mjs'
import {assertId,validateManifest,TIMEBASE,durationTicks} from '../manifest.mjs'

const TRACK='ai-motion-approved'
const text=(maxLength,defaultValue)=>({type:'string',maxLength,...(defaultValue===undefined?{required:true}:{default:defaultValue})})
const number=(min,max,defaultValue)=>({type:'number',min,max,default:defaultValue})
const color=defaultValue=>({type:'color',default:defaultValue})
const bool=defaultValue=>({type:'boolean',default:defaultValue})

// Only Canvas templates actually used by MotionCanvas. Other built-ins are
// hidden in the legacy catalogue; this is a reviewed explicit subset, not an
// automatic activation of every discovered script.
const CATALOG=Object.freeze({
  'callout': {
    name:'Destaque com seta',sha256:APPROVED_TEMPLATE_PINS['callout'],
    minSeconds:1.2,maxSeconds:8,fields:{
      text:text(24),x:number(.2,.8,.5),y:number(.15,.75,.3),targetX:number(.1,.9,.5),targetY:number(.1,.9,.5),
      arrow:bool(true),accent:color('#ffd23f'),text_color:color('#0b0b10'),
    },
  },
  'highlight-ring': {
    name:'Anel de destaque',sha256:APPROVED_TEMPLATE_PINS['highlight-ring'],
    minSeconds:1,maxSeconds:8,fields:{
      x:number(.1,.9,.5),y:number(.1,.9,.45),radius:number(.04,.25,.16),label:text(18,''),accent:color('#ffd23f'),
    },
  },
  'comparison': {
    name:'Comparação A/B',sha256:APPROVED_TEMPLATE_PINS['comparison'],
    minSeconds:1.5,maxSeconds:8,fields:{
      titleA:text(12),valueA:text(7),labelA:text(12,''),titleB:text(12),valueB:text(7),labelB:text(12,''),
      colorA:color('#3a3f5c'),colorB:color('#7c6cff'),y:number(.1,.6,.3),
    },
  },
  'progress-bar': {
    name:'Barra de progresso',sha256:APPROVED_TEMPLATE_PINS['progress-bar'],
    minSeconds:.5,maxSeconds:600,fields:{
      color:color('#7c6cff'),track:color('#ffffff'),thickness:number(.005,.025,.01),bottom:bool(true),
    },
  },
})
const plain=o=>o!==null&&typeof o==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(o))
const has=(o,k)=>Object.hasOwn(o,k)
const fail=message=>{throw new Error(message)}

function shape(obj,allowed,label) {
  if(!plain(obj)||Object.keys(obj).some(k=>!allowed.includes(k)))fail(label+' inválido ou contém campos não autorizados.')
}
export function listApprovedMotions() {
  return Object.entries(CATALOG).map(([templateId,spec])=>({templateId,name:spec.name,sha256:spec.sha256,
    minSeconds:spec.minSeconds,maxSeconds:spec.maxSeconds,params:structuredClone(spec.fields)}))
}

function paramsFor(templateId,input,width,height) {
  const spec=CATALOG[templateId]
  shape(input,Object.keys(spec.fields),'Parâmetros de motion')
  const entries=[]
  for(const [key,rule] of Object.entries(spec.fields)){
    const value=has(input,key)?input[key]:rule.default
    let valid
    if(rule.type==='string')valid=typeof value==='string'&&[...value].length<=rule.maxLength&&!/[\x00-\x1f\x7f]/.test(value)&&(!rule.required||!!value.trim())
    if(rule.type==='number')valid=typeof value==='number'&&Number.isFinite(value)&&value>=rule.min&&value<=rule.max
    if(rule.type==='color')valid=typeof value==='string'&&/^#[0-9a-fA-F]{6}$/.test(value)
    if(rule.type==='boolean')valid=typeof value==='boolean'
    if(!valid)fail('Parâmetro de motion inválido: '+key)
    entries.push([key,value])
  }
  const params=Object.fromEntries(entries)
  if(templateId==='highlight-ring'){
    // Keep the maximum animated pulse inside the viewport. This is geometry,
    // not a visual/face-safe-zone guarantee.
    const r=Math.min(width,height)*params.radius*1.4
    const x=params.x*width,y=params.y*height
    const labelSpace=params.label?height*.09:0
    if(x-r<width*.03||x+r>width*.97||y-r<height*.03||y+r+labelSpace>height*.97)fail('Anel de destaque excede a área segura geométrica.')
  }
  return params
}

function track(id,kind,name,short){
  return {id,kind,name,short,locked:false,hidden:false,muted:false,solo:false}
}

/** Compile a data-only sidecar to the current Remotion clip/track DTO. */
export async function compileMotionPlan({manifest,motions}){
  const m=validateManifest(manifest)
  const {fps,width,height}=m.format
  if(width<240||height<240)fail('Remotion exige dimensões mínimas de 240 pixels.')
  if(!Array.isArray(motions)||motions.length<1||motions.length>16)fail('Plano de motion deve ter de 1 a 16 overlays.')
  const total=durationTicks(m),step=TIMEBASE/fps
  const ids=new Set()
  const plan=motions.map(motion=>{
    shape(motion,['id','templateId','startTick','endTick','params'],'Motion')
    const id=assertId(motion.id)
    if(id.length>70||ids.has(id))fail('ID de motion duplicado ou extenso demais.')
    ids.add(id)
    const templateId=motion.templateId
    if(typeof templateId!=='string'||!has(CATALOG,templateId))fail('Template fora do catálogo aprovado.')
    const spec=CATALOG[templateId],{startTick,endTick}=motion
    if(!Number.isSafeInteger(startTick)||!Number.isSafeInteger(endTick)||startTick<0||endTick<=startTick||
      endTick>total||startTick%step||endTick%step)fail('Motion fora da duração ou da grade de frames.')
    const duration=(endTick-startTick)/TIMEBASE
    if(duration<spec.minSeconds||duration>spec.maxSeconds)fail('Duração incompatível com o template aprovado.')
    return {id,templateId,startTick,endTick,duration,params:paramsFor(templateId,motion.params,width,height)}
  }).sort((a,b)=>a.startTick-b.startTick||a.id.localeCompare(b.id))
  for(let i=1;i<plan.length;i++)if(plan[i].startTick<plan[i-1].endTick)fail('Overlays simultâneos não suportados neste adapter.')
  const clips=[],evidence=[]
  const templates=new Map()
  for(const item of plan){
    const {id,templateId,startTick,duration,params}=item
    const spec=CATALOG[templateId]
    let template=templates.get(templateId)
    if(!template){
      template=await readTemplate(templateId)
      // Git may convert LF to CRLF on Windows. Hash canonical line endings;
      // preserve the exact bytes read as text for the legacy equality check.
      const hash=createHash('sha256').update(template.code.replace(/\r\n/g,'\n')).digest('hex')
      if(template.id!==templateId||hash!==spec.sha256)fail('Código do template diverge da versão aprovada: '+templateId)
      const browser=compileForBrowser(template.code)
      if(browser.error)fail('Falha de compilação Canvas no navegador: '+templateId)
      templates.set(templateId,template)
    }
    const report=validateComposition({code:template.code,params,duration})
    if(!report.ok)fail('Template reprovado na validação do contrato de composição: '+templateId)
    const compiled=compile(template.code)
    // Use real target dimensions too; the legacy validator samples 1280x720.
    const samples=[0,.15,.5,.85,1].map(fraction=>{
      const t=Math.min(Math.max(0,duration-1/fps),duration*fraction)
      return {t, ...renderAt(compiled,{t,duration,width,height,fps,params})}
    })
    if(!samples.some(sample=>sample.draws>0))fail('Template sem comandos de desenho no formato escolhido.')
    clips.push({id:'overlay-'+id,trackId:TRACK,name:spec.name,kind:'motion',start:startTick/TIMEBASE,duration,
      offset:0,templateId,code:template.code,params,keyframes:[],props:makeProps()})
    evidence.push({id,templateId,sha256:spec.sha256,check:'canvas-command-probe',samples,warnings:report.warnings})
  }
  return {tracks:[track(TRACK,'motion','Motion aprovado','M')],clips,evidence}
}

const allowedExt=new Set(['.mp4','.mov','.m4v','.webm','.mkv'])
function observationsFor(m,observations){
  if(!Array.isArray(observations))fail('Observações de ingestão ausentes.')
  const found=new Map(),known=new Set(m.assets.map(a=>a.id))
  for(const obs of observations){
    if(!plain(obs)||!known.has(obs.id)||found.has(obs.id)||typeof obs.hasAudio!=='boolean'||
      !Number.isFinite(obs.durationSeconds)||obs.durationSeconds<=0)fail('Observação de mídia inválida ou duplicada.')
    found.set(obs.id,obs)
  }
  for(const c of m.cuts){
    const obs=found.get(c.assetId)
    if(!obs||c.outTick>Math.floor(obs.durationSeconds*m.format.fps+1e-6)*TIMEBASE/m.format.fps)fail('Corte sem observação válida de duração.')
  }
  return found
}

/**
 * Pure rendering DTO bridge, not the optional manual timeline projection.
 * Builds the current backend's project data from source intervals + approved overlays.
 */
export async function buildRemotionProject({manifest,motions,observations}){
  const m=validateManifest(manifest)
  const {fps,width,height}=m.format
  const found=observationsFor(m,observations)
  const compiled=await compileMotionPlan({manifest:m,motions})
  const tracks=[...compiled.tracks,track('ai-motion-base-video','video','Vídeo','V'),track('ai-motion-base-audio','audio','Áudio','A')]
  const clips=[...compiled.clips]
  const usedIds=new Set(m.cuts.map(c=>c.assetId)),media=[]
  for(const a of m.assets.filter(a=>usedIds.has(a.id))){
    const name=a.path.split('/').at(-1)
    if(a.id==='project')fail('ID de mídia reservado pelo formato de exportação.')
    if(name.length>200||!allowedExt.has(path.extname(name).toLowerCase()))fail('Formato de mídia não suportado pelo adapter Remotion.')
    media.push({id:a.id,name,kind:'video',hasAudio:found.get(a.id).hasAudio})
  }
  let cursor=0
  // Bounded stable IDs avoid extending arbitrary manifest IDs past legacy 80 chars.
  for(const [index,c] of m.cuts.entries()){
    const obs=found.get(c.assetId),asset=media.find(a=>a.id===c.assetId)
    const duration=(c.outTick-c.inTick)/TIMEBASE
    const common={name:asset.name,start:cursor/TIMEBASE,offset:c.inTick/TIMEBASE,duration,mediaId:asset.id}
    const link=obs.hasAudio?{linkId:'motion-av-'+index}:{}
    clips.push({...common,...link,id:'motion-base-v-'+index,trackId:'ai-motion-base-video',kind:'video',props:makeProps(),keyframes:[]})
    if(obs.hasAudio)clips.push({...common,...link,id:'motion-base-a-'+index,trackId:'ai-motion-base-audio',kind:'audio',props:makeProps(),keyframes:[]})
    cursor+=c.outTick-c.inTick
  }
  const project={name:m.projectId,width,height,fps,durationInFrames:cursor/(TIMEBASE/fps),clips,tracks,media}
  return {project,evidence:compiled.evidence}
}

async function hashBlob(blob){
  const digest=createHash('sha256')
  for await(const chunk of blob.stream())digest.update(chunk)
  return digest.digest('hex')
}

/** Create the real FormData contract consumed by renderStudioWithRemotion.
 * Files are explicitly supplied by the trusted local caller, never fetched by the model.
 * Their bytes must match the observations produced at ingest.
 */
export async function buildApprovedMotionFormData({manifest,motions,observations,files}){
  const {project,evidence}=await buildRemotionProject({manifest,motions,observations})
  if(!(files instanceof Map))fail('Forneça arquivos de mídia locais em um Map.')
  const obsById=new Map(observations.map(o=>[o.id,o]))
  const formData=new FormData()
  formData.set('project',JSON.stringify(project))
  let totalBytes=0
  const maxBytes=Math.min(150*1024*1024,Number(process.env.EDITUP_MAX_UPLOAD_BYTES||150*1024*1024))
  if(!Number.isFinite(maxBytes)||maxBytes<=0)fail('Limite de mídia inválido.')
  for(const asset of project.media){
    const file=files.get(asset.id),obs=obsById.get(asset.id)
    if(!(file instanceof File)||!file.size||path.extname(asset.name).toLowerCase()!==path.extname(file.name).toLowerCase())fail('Arquivo de mídia local ausente ou incompatível.')
    totalBytes+=file.size
    if(totalBytes>maxBytes)fail('Mídias excedem o limite do exportador Remotion.')
    if(!/^[a-f0-9]{64}$/.test(obs.sha256??'')||await hashBlob(file)!==obs.sha256)fail('Arquivo diverge do SHA-256 observado na ingestão.')
    formData.set(asset.id,file,asset.name)
  }
  return {formData,project,evidence}
}

/** Real, optional local adapter. This deliberately does NOT use the paid visual
 * review variant. The legacy renderer performs ffprobe + full decode checks.
 * Requires an explicitly installed Chromium browser, not an automatic download.
 */
export async function renderApprovedMotionProject(options){
  const chromium=process.env.EDITUP_CHROMIUM_PATH
  if(!chromium||!path.isAbsolute(chromium)||!(await stat(chromium).catch(()=>null))?.isFile())fail('Configure EDITUP_CHROMIUM_PATH com um Chromium local instalado.')
  const {formData,evidence,project}=await buildApprovedMotionFormData(options)
  const {renderStudioWithRemotion}=await import('../../editup/remotion-export.mjs')
  const video=await renderStudioWithRemotion(formData)
  if(!Buffer.isBuffer(video)||video.length===0)fail('Remotion não devolveu um MP4.')
  return {video,project,evidence,technicalValidation:'legacy-renderer-returned-after-stream-and-decode-checks'}
}
