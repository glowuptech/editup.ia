import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import os from 'node:os'
import path from 'node:path'
import { validateManifest, TIMEBASE, durationTicks } from './manifest.mjs'
import { projectTimeline } from './timeline-bridge.mjs'
import { makeProps } from '../engine/defaults.mjs'
import { probeMedia } from './media/index.mjs'
import { inspectBlackFrames } from './media/quality.mjs'

// Inline HTTP transport is deliberately small. Larger media must use a separately
// authorized object-storage/renderer service, not a URL provided by the caller.
export const CLOUD_RENDER_INPUT_BYTES = 4 * 1024 * 1024
export const CLOUD_RENDER_OUTPUT_BYTES = 4 * 1024 * 1024
const allowedExt = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv'])
const reserved = new Set(['manifest','sourceHashes','project','engine','visualReview'])
const invalid = (message,status=400) => Object.assign(new Error(message),{status})

function checkInput(manifest,files,sourceHashes) {
  let m
  try{m=validateManifest(manifest)}catch(e){throw invalid(String(e.message||'Manifesto inválido.'))}
  if(m.format.width<240||m.format.height<240)throw invalid('Remotion exige dimensões mínimas de 240 pixels.')
  if(!(files instanceof Map)||files.size!==m.assets.length)throw invalid('Envie exatamente um arquivo por ID do manifesto.')
  if(sourceHashes!==undefined&&(!sourceHashes||typeof sourceHashes!=='object'||Array.isArray(sourceHashes)||
    Object.keys(sourceHashes).length!==m.assets.length))throw invalid('Hashes de origem inválidos.')
  let bytes=0
  for(const asset of m.assets){
    const file=files.get(asset.id),ext=path.extname(asset.path).toLowerCase()
    // path is only the original display filename in the cloud contract, never a filesystem path.
    if(reserved.has(asset.id)||asset.path.includes('/')||asset.path.length>200||!allowedExt.has(ext)||
       !(file instanceof File)||file.name!==asset.path||!Number.isSafeInteger(file.size)||file.size<1)throw invalid('Arquivo de origem inválido ou ausente; use somente o nome original do arquivo.')
    bytes+=file.size
    if(bytes>CLOUD_RENDER_INPUT_BYTES)throw invalid('Mídias excedem 4 MiB neste transporte web. Arquivos maiores exigem armazenamento e renderização próprios.',413)
    if(sourceHashes!==undefined&&(!Object.hasOwn(sourceHashes,asset.id)||!(/^[a-f0-9]{64}$/.test(sourceHashes[asset.id]))))throw invalid('SHA-256 de origem inválido.')
  }
  return m
}
function track(id,name,kind){return {id,name,kind,hidden:false,muted:false,solo:false}}
function renderDTO(m,observations){
  const ids=new Set(m.cuts.map(c=>c.assetId)),observed=new Map(observations.map(a=>[a.id,a]))
  const media=m.assets.filter(a=>ids.has(a.id)).map(a=>({id:a.id,name:a.path,kind:'video',hasAudio:observed.get(a.id).hasAudio}))
  const tracks=[track('cloud-video','Vídeo','video'),track('cloud-audio','Áudio','audio')]
  const clips=[];let cursor=0
  for(const [index,cut] of m.cuts.entries()){
    const a=media.find(item=>item.id===cut.assetId),duration=(cut.outTick-cut.inTick)/TIMEBASE
    const common={name:a.name,start:cursor/TIMEBASE,duration,offset:cut.inTick/TIMEBASE,mediaId:a.id,props:makeProps(),keyframes:[]}
    const linked=a.hasAudio?{linkId:'cloud-av-'+index}:{}
    clips.push({...common,...linked,id:'cloud-v-'+index,kind:'video',trackId:'cloud-video'})
    if(a.hasAudio)clips.push({...common,...linked,id:'cloud-a-'+index,kind:'audio',trackId:'cloud-audio',props:makeProps(),keyframes:[]})
    cursor+=cut.outTick-cut.inTick
  }
  return {name:m.projectId,width:m.format.width,height:m.format.height,fps:m.format.fps,durationInFrames:durationTicks(m)/(TIMEBASE/m.format.fps),clips,tracks,media}
}

/** Ingest actual File bytes and build the renderer data contract, not the manual timeline.
 * This is separately testable without Chromium and uses no client filesystem paths or URLs. */
export async function prepareCloudRender({manifest,files,sourceHashes,signal,ffprobePath}){
  const m=checkInput(manifest,files,sourceHashes)
  signal?.throwIfAborted()
  const directory=await mkdtemp(path.join(os.tmpdir(),'editup-cloud-ingest-'))
  try{
    const observations=[]
    for(const [index,a] of m.assets.entries()){
      signal?.throwIfAborted()
      const file=files.get(a.id),staged=path.join(directory,'source-'+index+path.extname(a.path).toLowerCase())
      const hash=createHash('sha256')
      await pipeline(Readable.fromWeb(file.stream()),async function* (source){
        for await(const chunk of source){signal?.throwIfAborted();hash.update(chunk);yield chunk}
      },createWriteStream(staged,{flags:'wx',mode:0o600}),{signal})
      const sha256=hash.digest('hex')
      if(sourceHashes&&sourceHashes[a.id]!==sha256)throw invalid('Arquivo diverge do SHA-256 de origem.')
      let probe
      try{probe=await probeMedia(staged,{allowedRoot:directory,ffprobePath,signal})}
      catch(e){if(signal?.aborted)throw e;throw invalid('Arquivo não pôde ser validado pelo FFprobe.',422)}
      if(m.cuts.some(c=>c.assetId===a.id&&c.outTick>Math.floor(probe.durationSeconds*m.format.fps+1e-6)*(TIMEBASE/m.format.fps)))throw invalid('Corte excede a duração observada da origem.')
      observations.push({id:a.id,sha256,hasAudio:probe.hasAudio,durationSeconds:probe.durationSeconds,width:probe.width,height:probe.height})
    }
    const project=renderDTO(m,observations)
    const formData=new FormData()
    formData.set('project',JSON.stringify(project))
    for(const media of project.media)formData.set(media.id,files.get(media.id))
    return {manifest:m,observations,project,formData}
  }finally{await rm(directory,{recursive:true,force:true})}
}

/** Headless cloud render using the application's existing Remotion renderer.
 * Requires a Chromium executable provisioned in the server environment; never downloads automatically.
 * Abort is checked before and after Remotion (legacy renderer does not accept a cancellation signal). */
export async function cloudRender({manifest,files,sourceHashes,signal}={}){
  const prepared=await prepareCloudRender({manifest,files,sourceHashes,signal})
  signal?.throwIfAborted()
  const chromium=process.env.EDITUP_CHROMIUM_PATH
  if(!chromium||!path.isAbsolute(chromium)||!(await stat(chromium).catch(()=>null))?.isFile()){
    throw invalid('Render web indisponível: configure o executável Chromium no ambiente do servidor (EDITUP_CHROMIUM_PATH).',503)
  }
  const {renderStudioWithRemotion}=await import('../editup/remotion-export.mjs')
  let video
  try{video=await renderStudioWithRemotion(prepared.formData)}
  catch(e){
    signal?.throwIfAborted()
    if(/failed to launch the browser|browser executable|cannot find.*chromium|chrome.*not found/i.test(String(e?.message||''))){
      throw invalid('Chromium do servidor indisponível ou não executável; verifique binário e dependências na implantação.',503)
    }
    throw e
  }
  signal?.throwIfAborted()
  // Backend only returns after ffprobe stream validation and full FFmpeg decode.
  if(!Buffer.isBuffer(video)||video.length===0||video.subarray(4,8).toString()!=='ftyp')throw invalid('Renderizador não devolveu MP4 válido.',502)
  if(video.length>CLOUD_RENDER_OUTPUT_BYTES)throw invalid('MP4 acima de 4 MiB neste transporte web. O resultado precisa de armazenamento de objetos.',413)
  const directory=await mkdtemp(path.join(os.tmpdir(),'editup-cloud-qa-'))
  try{
    const out=path.join(directory,'validated.mp4')
    await writeFile(out,video,{flag:'wx',mode:0o600})
    const {ffmpegPath}=await import('../ffmpeg-tools.mjs')
    const blackFrames=await inspectBlackFrames(out,{allowedRoot:directory,ffmpegPath,signal})
    signal?.throwIfAborted()
    // Only now project the optional manual timeline, with source identity from the actual ingestion.
    const timeline=projectTimeline(prepared.manifest,prepared.observations)
    const result={jobId:randomUUID(),manifestRevision:prepared.manifest.revision,durationFrames:prepared.project.durationInFrames,
      sha256:createHash('sha256').update(video).digest('hex'),bytes:video.length,needsVisualReview:Boolean(blackFrames.warning)}
    return {video,timeline,result,observations:prepared.observations,qa:{technicalValidation:'remotion-streams-and-full-decode',blackFrames}}
  }finally{await rm(directory,{recursive:true,force:true})}
}
