import {TIMEBASE,validateManifest,durationTicks,assertAssetPath} from './manifest.mjs'
import {groupSentences} from '../autoedit/analysis-core.mjs'
import {speechAudio} from '../speech-audio.mjs'
import {FPS} from '../timeline.mjs'
import {parseTimeline,hashSelectedFile} from './bridge-import.mjs'
import {parseRenderResult,verifyRenderFile} from './result-preview.mjs'
import {projectTimeline} from './timeline-bridge.mjs'

export const CLOUD_INPUT_LIMIT=3_650_000
const RESPONSE_LIMIT=3_800_000
const MAX_ASR_CALLS=8
const VIDEO_EXT=/\.(mp4|mov|m4v|webm|mkv)$/i
const fail=message=>{throw new Error(message)}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function sameRecord(a,b){return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k])}
function validateFile(file,name) {
  if(!(file instanceof File)||file.name!==name||!VIDEO_EXT.test(name)||name.length>200||name.includes('/')||name.includes('\\')||file.size<1)fail('Revincule cada ID ao arquivo de vídeo original indicado.')
  assertAssetPath(name)
}
export function validateCloudFiles(manifest,files) {
  const m=validateManifest(manifest)
  if(m.assets.some(a=>a.id==='manifest')||!(files instanceof Map)||files.size!==m.assets.length)fail('Selecione um original para cada ID; manifest é um ID reservado.')
  if(m.format.width<240||m.format.height<240)fail('Render cloud exige largura e altura mínimas de 240 pixels.')
  let bytes=new TextEncoder().encode(JSON.stringify(m)).length
  for(const a of m.assets){const file=files.get(a.id);validateFile(file,a.path);bytes+=file.size}
  if(bytes>CLOUD_INPUT_LIMIT)fail('Arquivos acima do limite da renderização em nuvem (3,65 MB). O suporte a vídeos maiores está em desenvolvimento.')
  return m
}

/** Keep browser-only audio decode independent of timeline; timecodes from actual ASR words. */
export async function buildCloudCandidates({assets,projectId,format,language='auto',transcribe,signal,onProgress,decode=speechAudio}) {
  if(!Array.isArray(assets)||!assets.length||assets.length>32||typeof transcribe!=='function')fail('Selecione vídeos com fala.')
  if(!['auto','pt','en','es'].includes(language))fail('Idioma inválido.')
  if(assets.some(a=>a.kind!=='video'||a.hasAudio!==true||!Number.isFinite(a.duration)||a.duration<1/FPS))fail('O modo briefing exige vídeos com faixa de áudio. Use manifesto para vídeos sem fala.')
  const possible=assets.reduce((n,a)=>n+Math.ceil(a.duration/45),0)
  if(possible>MAX_ASR_CALLS)fail('Esta fase aceita até 8 trechos de áudio de 45 segundos. Divida a seleção.')
  const refs=assets.map((a,i)=>({id:'asset-'+(i+1),path:a.file.name}))
  const files=new Map(refs.map((a,i)=>[a.id,assets[i].file]))
  const base={version:1,timebase:TIMEBASE,projectId,revision:1,format:{fps:format.fps,width:format.width,height:format.height,fit:'cover'},assets:refs}
  validateCloudFiles({...base,cuts:[{id:'probe',assetId:refs[0].id,inTick:0,outTick:TIMEBASE/format.fps}]},files)
  const cuts=[],segments=[],step=TIMEBASE/format.fps
  let calls=0
  for(const [i,a] of assets.entries()){
    signal?.throwIfAborted()
    const words=[]
    for await(const chunk of decode({clip:{sourceIn:0,length:Math.floor(a.duration*FPS),start:0},asset:a},signal)){
      signal?.throwIfAborted()
      if(chunk.duration<0.3)continue
      if(++calls>MAX_ASR_CALLS)fail('Limite de transcrições atingido.')
      onProgress?.({asset:a.name,index:i+1,count:assets.length,calls})
      const response=await transcribe(chunk.audio,language,signal)
      if(!Array.isArray(response?.words)||response.words.length>6000)fail('Transcrição inválida.')
      for(const w of response.words){
        if(typeof w.w!=='string'||!w.w.trim()||w.w.length>200||!Number.isFinite(w.s)||!Number.isFinite(w.e)||w.s<0||w.e<=w.s||w.e>chunk.duration+0.1)continue
        const s=chunk.start/FPS+w.s,e=Math.min(a.duration,chunk.start/FPS+w.e)
        if(e>s)words.push({w:w.w.trim(),s,e})
      }
    }
    words.sort((x,y)=>x.s-y.s)
    let last=0
    const before=cuts.length
    for(const sentence of groupSentences(words)){
      const from=Math.max(last,Math.floor(sentence.start*format.fps))
      const to=Math.min(Math.floor(a.duration*format.fps),Math.ceil(sentence.end*format.fps))
      if(to<=from||!sentence.text.trim())continue
      if(cuts.length===32)fail('Mais de 32 trechos candidatos. Divida os vídeos em lotes.')
      if(sentence.text.length>2000)fail('Trecho de fala excede limite.')
      const id='take-'+(cuts.length+1)
      cuts.push({id,assetId:refs[i].id,inTick:from*step,outTick:to*step})
      segments.push({id,text:sentence.text})
      last=to
    }
    if(cuts.length===before)fail('Não foi detectada fala no vídeo '+a.name+'. Use o manifesto para editar sem transcrição.')
  }
  return {manifest:validateCloudFiles({...base,cuts},files),segments,files,calls}
}

async function boundedBody(response,max){
  if(!response.body||Number(response.headers.get('content-length'))>max)fail('Resposta excede o limite de download da nuvem.')
  const reader=response.body.getReader(),parts=[]
  let n=0,done=false
  try{
    for(;;){const r=await reader.read();if(r.done){done=true;break}n+=r.value.byteLength;if(n>max)fail('Resposta excede o limite de download da nuvem.');parts.push(r.value)}
    return new Blob(parts)
  }finally{if(!done)await reader.cancel().catch(()=>{});reader.releaseLock()}
}
async function asJson(response,max=512*1024){
  if(!response.headers.get('content-type')?.startsWith('application/json'))fail('Resposta do servidor inválida.')
  return JSON.parse(await (await boundedBody(response,max)).text())
}
function assertPlanResponse(original,chosen,maxDurationTicks){
  const m=validateManifest(chosen)
  if(m.projectId!==original.projectId||m.revision!==original.revision||!sameRecord(m.format,original.format)||m.assets.length!==original.assets.length||
     m.assets.some((a,i)=>!sameRecord(a,original.assets[i]))||m.cuts.some(c=>!original.cuts.some(x=>sameRecord(x,c)))||durationTicks(m)>maxDurationTicks)fail('O plano alterou dados que não poderiam ser modificados.')
  return m
}

/** Same-origin calls only; Supabase session is provided by existing application auth. No key/model credentials in UI. */
/** @param {{token:string,fetchImpl?:typeof fetch}} options */
export function createCloudClient({token,fetchImpl=globalThis.fetch}){
  if(typeof token!=='string'||!token||/[\r\n]/.test(token))fail('Entre na sua conta para executar na nuvem.')
  async function send(url,{body,signal,json=false,method='POST'}){
    const response=await fetchImpl(url,{method,body:json?JSON.stringify(body):body,headers:{Authorization:'Bearer '+token,...(json?{'Content-Type':'application/json'}:{})},
      mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store',signal})
    if(!response.ok){
      if(response.status===401||response.status===403)fail('Sessão ou autorização recusada. Entre na sua conta e confira as integrações.')
      if(response.status===413)fail('Limite de mídia da nuvem excedido. O suporte a vídeos maiores está em desenvolvimento.')
      fail('A operação na nuvem falhou (HTTP '+response.status+'). Consulte os diagnósticos do servidor.')
    }
    return response
  }
  return Object.freeze({
    async getPlanConfig(signal){
      const data=await asJson(await send('/api/ai-first/plan',{method:'GET',signal}))
      if(!['openai','anthropic'].includes(data.provider)||typeof data.model!=='string'||!data.model.trim()||data.requiresPaidConsent!==true)fail('Configuração do diretor indisponível.')
      return {provider:data.provider,model:data.model.slice(0,100)}
    },
    async transcribe(audio,language,signal){
      if(!(audio instanceof Blob)||audio.type!=='audio/wav'||audio.size>2_000_000)fail('Trecho de áudio inválido.')
      const form=new FormData();form.set('audio',audio,'fala.wav');if(language!=='auto')form.set('language',language)
      return asJson(await send('/api/autoedit/transcribe',{body:form,signal}))
    },
    async plan({manifest,segments,brief,maxDurationTicks,provider,allowPaid,signal}){
      const m=validateManifest(manifest)
      if(allowPaid!==true||!['openai','anthropic'].includes(provider))fail('Autorize o provedor de IA antes de planejar.')
      if(typeof brief!=='string'||!brief.trim()||brief.length>4000||!Number.isSafeInteger(maxDurationTicks)||maxDurationTicks<1||maxDurationTicks>600*TIMEBASE)fail('Briefing ou duração inválida.')
      const data=await asJson(await send('/api/ai-first/plan',{body:{manifest:m,segments,brief,maxDurationTicks,provider,allowPaid:true},json:true,signal}))
      if(data.report?.provider!==provider)fail('O provedor da resposta diverge do autorizado.')
      return {manifest:assertPlanResponse(m,data.manifest,maxDurationTicks),report:{provider,model:typeof data.report?.model==='string'?data.report.model.slice(0,100):undefined}}
    },
    async render(manifest,files,signal){
      const m=validateCloudFiles(manifest,files)
      const form=new FormData();form.set('manifest',JSON.stringify(m))
      for(const a of m.assets)form.set(a.id,files.get(a.id))
      const response=await send('/api/ai-first/render',{body:form,signal})
      const mime=response.headers.get('content-type')
      if(!mime?.startsWith('multipart/form-data;'))fail('Resposta de renderização não contém artefatos.')
      const raw=await boundedBody(response,RESPONSE_LIMIT)
      const out=await new Response(raw,{headers:{'Content-Type':mime}}).formData()
      const video=out.get('video'),timelineText=out.get('timeline'),resultText=out.get('result')
      if(!(video instanceof File)||video.type!=='video/mp4'||typeof timelineText!=='string'||typeof resultText!=='string')throw new Error('Artefatos incompletos.')
      const timeline=parseTimeline(timelineText),result=parseRenderResult(resultText)
      const obs=timeline.assets.map(a=>({id:a.id,sha256:a.sha256,hasAudio:a.hasAudio,durationSeconds:a.duration}))
      if(!equal(timeline,projectTimeline(m,obs))||result.durationFrames!==durationTicks(m)/(TIMEBASE/m.format.fps))fail('Artefatos não correspondem ao plano renderizado.')
      for(const a of timeline.assets)if(await hashSelectedFile(files.get(a.id),signal)!==a.sha256)fail('O hash dos originais diverge da timeline.')
      await verifyRenderFile(result,video,signal)
      return {video,timeline,timelineText,result,resultText,manifest:m}
    },
  })
}
