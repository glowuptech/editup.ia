import {assertId, validateManifest, TIMEBASE} from './manifest.mjs'
import {parseTimeline, hashSelectedFile} from './bridge-import.mjs'
import {parseRenderResult} from './result-preview.mjs'

export const LOCAL_WORKER_URL = 'http://127.0.0.1:4317'
const MAX_JSON = 2_000_000
const MAX_VIDEO = 512 * 1024 ** 2
const TERMINAL = new Set(['succeeded','failed','cancelled'])
const STATUS = new Set(['queued','running','succeeded','failed','cancelled'])

export function isLocalEditorOrigin(origin) {
  try {
    const url = new URL(origin)
    return url.origin === origin && url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname) && !!url.port
  } catch { return false }
}

export function isTerminalJob(status) { return TERMINAL.has(status) }

export function makeAutoRequest({projectId, format, paths, brief, durationSeconds, language = 'auto'}) {
  assertId(projectId)
  if (typeof brief !== 'string' || !brief.trim() || brief.length > 4000) throw new Error('Escreva um briefing de até 4.000 caracteres.')
  if (!['auto','pt','en','es'].includes(language)) throw new Error('Idioma inválido.')
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 600) throw new Error('Duração máxima de até 600 segundos.')
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 32 || new Set(paths).size !== paths.length) throw new Error('Informe 1–32 caminhos distintos.')
  if (paths.some(p=>typeof p !== 'string' || p.split('/')[0].toLowerCase()==='.editup-ai-first')) throw new Error('Não use a pasta interna de jobs como fonte.')
  const assets = paths.map((path,i) => ({id:'asset-'+(i+1),path}))
  const m = validateManifest({version:1,timebase:TIMEBASE,projectId,revision:1,format:{fps:format.fps,width:format.width,height:format.height,fit:'cover'},assets,
    cuts:[{id:'check',assetId:assets[0].id,inTick:0,outTick:TIMEBASE/format.fps}]})
  const frames=Math.floor(durationSeconds*m.format.fps)
  if (frames<1) throw new Error('Duração máxima inferior a um quadro.')
  return {projectId:m.projectId,revision:m.revision,format:m.format,assets:m.assets,brief,maxDurationTicks:frames*TIMEBASE/m.format.fps,language}
}

async function boundedBytes(response,max) {
  if (!response.body) throw new Error('Resposta local sem conteúdo.')
  const declared=Number(response.headers.get('content-length'))
  if (declared>max) throw new Error('O arquivo excede o limite de download do editor.')
  const reader=response.body.getReader(), parts=[]
  let bytes=0, done=false
  try {
    for (;;) {
      const next=await reader.read()
      if(next.done){done=true;break}
      bytes+=next.value.byteLength
      if(bytes>max)throw new Error('O arquivo excede o limite de download do editor.')
      parts.push(next.value)
    }
    return new Blob(parts)
  } finally {
    if(!done)await reader.cancel().catch(()=>{})
    reader.releaseLock()
  }
}

function parseJob(data, expectedId) {
  if(!data || typeof data!=='object' || Array.isArray(data) || !STATUS.has(data.status) ||
    typeof data.phase!=='string'||!/^[a-z0-9_-]{1,80}$/.test(data.phase))throw new Error('Estado de job local inválido.')
  assertId(data.jobId)
  if(expectedId && data.jobId!==expectedId)throw new Error('O worker devolveu outro job.')
  const result=data.status==='succeeded' ? parseRenderResult(JSON.stringify(data.result)) : undefined
  if(result && result.jobId!==data.jobId)throw new Error('Resultado não corresponde ao job.')
  // Do not expose raw errors or event payloads; they may include local paths or sensitive diagnostics.
  return {jobId:data.jobId,status:data.status,phase:data.phase,...(result?{result}:{})}
}

/** Browser-local only. Token stays in caller memory; never in URL, storage or cookies.
 * @param {{token:string,origin?:string,fetchImpl?:typeof fetch}} options
 */
export function createWorkerClient({token,origin=globalThis.location?.origin,fetchImpl=globalThis.fetch}) {
  if(!isLocalEditorOrigin(origin))throw new Error('Abra o editor instalado localmente via HTTP localhost para usar o worker.')
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{24,256}$/.test(token))throw new Error('Informe o token da sessão exibido pelo worker.')
  if(typeof fetchImpl!=='function')throw new Error('Fetch indisponível.')
  const send=async (route,{method='GET',body,signal}={}) => {
    const headers={Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})}
    let response
    try {
      response=await fetchImpl(LOCAL_WORKER_URL+route,{method,headers,body:body!==undefined?JSON.stringify(body):undefined,signal,
        mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'})
    } catch(error) {
      if(signal?.aborted)throw error
      throw new Error('Worker local indisponível ou conexão interrompida; verifique o terminal e o token.')
    }
    if(!response.ok){
      // Do not echo worker error bodies (credentials/filesystem details are local diagnostics).
      if(response.status===401||response.status===403)throw new Error('Worker recusou o token ou a origem do editor.')
      throw new Error('O worker recusou a operação (HTTP '+response.status+'). Consulte o terminal local.')
    }
    return response
  }
  const getJson=async(route,options)=>{
    const response=await send(route,options)
    if(!response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new Error('Resposta local não é JSON.')
    return JSON.parse(await (await boundedBytes(response,MAX_JSON)).text())
  }
  const pathFor=id=>'/v1/jobs/'+assertId(id)
  return Object.freeze({
    async submitManifest(manifest,signal){
      return parseJob(await getJson('/v1/jobs',{method:'POST',body:validateManifest(manifest),signal}))
    },
    async submitAuto(request,allowPaid,signal){
      if(allowPaid!==true)throw new Error('Autorize explicitamente a chamada paga antes de iniciar.')
      return parseJob(await getJson('/v1/auto-jobs',{method:'POST',body:{request,allowPaid:true},signal}))
    },
    async getJob(id,signal){return parseJob(await getJson(pathFor(id),{signal}),id)},
    async cancelJob(id,signal){return parseJob(await getJson(pathFor(id)+'/cancel',{method:'POST',signal}),id)},
    async getTimeline(id,signal){
      const response=await send(pathFor(id)+'/timeline',{signal})
      const text=await (await boundedBytes(response,MAX_JSON)).text()
      parseTimeline(text)
      return new Blob([text],{type:'application/json'})
    },
    async getVideo(job,signal){
      const state=parseJob(job)
      if(state.status!=='succeeded'||!state.result)throw new Error('O job não terminou com sucesso.')
      if(state.result.bytes>MAX_VIDEO)throw new Error('O MP4 excede 512 MiB. Abra o arquivo diretamente na pasta do job.')
      const response=await send(pathFor(state.jobId)+'/video',{signal})
      if(!response.headers.get('content-type')?.toLowerCase().startsWith('video/mp4'))throw new Error('Resposta local não é MP4.')
      const blob=await boundedBytes(response,state.result.bytes)
      if(blob.size!==state.result.bytes || await hashSelectedFile(blob,signal)!==state.result.sha256)throw new Error('MP4 não corresponde ao hash esperado.')
      return new Blob([blob],{type:'video/mp4'})
    },
  })
}
