import http from 'node:http'
import path from 'node:path'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { validateManifest, TIMEBASE } from '../manifest.mjs'
import { workspaceRoot, resolveAsset, readJSON, hashFile } from '../workspace.mjs'
import { runEditJob } from '../job.mjs'

const MAX_BODY = 128 * 1024
const MAX_JOBS = 64
const validId = /^[a-f0-9-]{36}$/
const phases = new Set(['ingest','render','validate','bridge','complete'])
const statuses = new Set(['running','succeeded','failed','cancelled'])
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

function validateOrigin(origin) {
  let url
  try { url = new URL(origin) } catch { throw new Error('Informe a origem HTTP(S) local exata do editor.') }
  if (url.origin !== origin || !['http:','https:'].includes(url.protocol) ||
      !['127.0.0.1','localhost','[::1]'].includes(url.hostname)) {
    throw new Error('Origem do editor deve ser HTTP(S) local exata, sem caminho ou wildcard.')
  }
  return origin
}
function bodyError(message, status = 400) {
  return Object.assign(new Error(message), { status })
}
function json(res,status,body) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(body))
}
function authEqual(value,token) {
  if (typeof value !== 'string') return false
  const expected = Buffer.from('Bearer '+token), actual = Buffer.from(value)
  return actual.length===expected.length && timingSafeEqual(expected,actual)
}
function singleton(req,name) {
  return req.headersDistinct?.[name]?.length===1 ? req.headers[name] : undefined
}
async function parseBody(req) {
  if (singleton(req,'content-type') !== 'application/json') throw bodyError('Content-Type application/json obrigatório.',415)
  const length = req.headers['content-length']
  if (length !== undefined && Number(length)>MAX_BODY) throw bodyError('Corpo acima do limite.',413)
  const chunks=[];let size=0
  for await(const chunk of req) {
    size+=chunk.length
    if(size>MAX_BODY)throw bodyError('Corpo acima do limite.',413)
    chunks.push(chunk)
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw bodyError('JSON inválido.')}
}
function strictObject(value,keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(k=>keys.includes(k))
}
function validateAuto(body) {
  if (!strictObject(body,['request','allowPaid']) || body.allowPaid!==true) throw bodyError('A chamada paga exige allowPaid:true.',403)
  const r=body.request
  if (!strictObject(r,['projectId','revision','format','assets','brief','maxDurationTicks','language']) ||
      !Array.isArray(r.assets)||!r.assets.length||typeof r.brief!=='string'||!r.brief.trim()||r.brief.length>4000 ||
      !Number.isSafeInteger(r.maxDurationTicks)||r.maxDurationTicks< TIMEBASE/r.format?.fps||r.maxDurationTicks>600*TIMEBASE ||
      (r.language!==undefined && (typeof r.language!=='string'||!/^(auto|[a-z]{2,3})$/.test(r.language)))) {
    throw bodyError('Pedido de AutoEdit inválido.')
  }
  const manifest=validateManifest({version:1,timebase:TIMEBASE,projectId:r.projectId,revision:r.revision,format:r.format,assets:r.assets,
    cuts:[{id:'preflight',assetId:r.assets[0]?.id,inTick:0,outTick:TIMEBASE/r.format?.fps}]})
  return {request:structuredClone(r),assets:manifest.assets}
}
function now(){return new Date().toISOString()}
function mark(job,status,phase) {
  job.status=status;job.phase=phase
  job.events.push({phase,status,at:now()})
}
function summarize(result) {
  return {jobId:result.jobId,manifestRevision:result.manifestRevision,durationFrames:result.durationFrames,
    sha256:result.sha256,bytes:result.bytes,needsVisualReview:result.needsVisualReview}
}

/** Explicitly start on IPv4 loopback only; no listening/import side effect. */
export async function startLocalWorker({root,origin,port=4317,allowPaid=false,timeoutMs=30*60_000,
  ffmpegPath,ffprobePath,whisperOptions={}}={}) {
  if(typeof root!=='string'||!path.isAbsolute(root))throw new Error('Raiz do worker deve ser um caminho local absoluto.')
  const base=await workspaceRoot(root)
  validateOrigin(origin)
  if(!Number.isInteger(port)||port<0||port>65535)throw new Error('Porta inválida.')
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>3600_000)throw new Error('Prazo do worker inválido.')
  const token=randomBytes(32).toString('base64url'), jobs=new Map()
  let active=null,closing=false,endpoint,host
  async function readEngineState(job) {
    try {
      const file=await resolveAsset(base,'.editup-ai-first/jobs/'+job.id+'/state.json')
      const s=await readJSON(file)
      if(s.jobId===job.id&&phases.has(s.phase)&&statuses.has(s.status)&&Array.isArray(s.events))return s
    } catch {}
    return null
  }
  async function snapshot(job) {
    let phase=job.phase, events=[...job.events]
    // Engine state is actual persistent progress. Do not claim completion before the run resolves.
    const s=await readEngineState(job)
    if(s){
      if(job.status==='running'&&s.status==='running')phase=s.phase
      const e=s.events.slice(0,100).filter(x=>phases.has(x.phase)&&statuses.has(x.status)&&
        typeof x.at==='string'&&timestampPattern.test(x.at)&&(x.status==='running'||x.status===job.status))
        .map(x=>({phase:x.phase,status:x.status,at:x.at}))
      events=[...events,...e].sort((a,b)=>a.at.localeCompare(b.at))
    }
    return {jobId:job.id,status:job.status,phase,events,cancellationRequested:job.cancellationRequested,
      ...(job.error?{error:job.error}:{}),...(job.result?{result:summarize(job.result)}:{})}
  }
  async function launch(job, input, auto) {
    const abort=job.controller, timer=setTimeout(()=>{
      job.timedOut=true;abort.abort()
    },timeoutMs)
    try {
      const shared={root:base,jobId:job.id,signal:abort.signal,ffmpegPath,ffprobePath}
      const result=auto
        ? await (await import('../pipeline.mjs')).runAutonomousEdit({...shared,request:input,allowPaid:true,whisperOptions})
        : await runEditJob({...shared,manifest:input,timeoutMs})
      abort.signal.throwIfAborted()
      if(result?.jobId!==job.id||!Number.isSafeInteger(result.bytes)||result.bytes<1||
          !/^[a-f0-9]{64}$/.test(result.sha256)||typeof result.video!=='string')throw new Error('Resultado inválido.')
      // Results are served only from the owned job, with safe relative paths and successful artifacts.
      const videoRel='.editup-ai-first/jobs/'+job.id+'/'+result.video
      const video=await resolveAsset(base,videoRel)
      if((await stat(video)).size!==result.bytes || await hashFile(video,abort.signal)!==result.sha256)throw new Error('Artefato divergente.')
      const timeline=await readJSON(await resolveAsset(base,'.editup-ai-first/jobs/'+job.id+'/timeline.json'))
      abort.signal.throwIfAborted()
      job.videoRel=videoRel;job.timeline=timeline;job.result=summarize(result)
      mark(job,'succeeded','complete')
    }catch{
      const engineState=await readEngineState(job)
      if(engineState&&engineState.phase!=='complete')job.phase=engineState.phase
      if(job.result){delete job.result;delete job.videoRel;delete job.timeline}
      if(job.timedOut){job.error='O trabalho excedeu o prazo do worker.';mark(job,'failed',job.phase)}
      else if(abort.signal.aborted){mark(job,'cancelled',job.phase)}
      else{job.error='Falha na execução local. Consulte o estado ou diagnóstico do job no workspace.';mark(job,'failed',job.phase)}
    }finally{
      clearTimeout(timer)
      if(active===job)active=null
    }
  }
  async function handle(req,res){
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    // Host is intentionally numeric and exact, not any alias usable under DNS rebinding.
    if(singleton(req,'host')!==host||singleton(req,'origin')!==origin||req.socket.remoteAddress!=='127.0.0.1'){
      return json(res,403,{error:'Origem ou host local não autorizado.'})
    }
    res.setHeader('Access-Control-Allow-Origin',origin)
    res.setHeader('Vary','Origin')
    if(req.method==='OPTIONS'){
      if(!['GET','POST'].includes(singleton(req,'access-control-request-method'))||
          !(req.headers['access-control-request-headers']||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean).every(h=>['authorization','content-type'].includes(h))){
        return json(res,403,{error:'Preflight não autorizado.'})
      }
      res.setHeader('Access-Control-Allow-Methods','GET, POST')
      res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type')
      if(req.headers['access-control-request-private-network']==='true')res.setHeader('Access-Control-Allow-Private-Network','true')
      res.writeHead(204);return res.end()
    }
    if(!authEqual(singleton(req,'authorization'),token))return json(res,401,{error:'Token local inválido.'})
    if(closing)return json(res,503,{error:'Worker encerrando.'})
    if(req.method==='POST'&&['/v1/jobs','/v1/auto-jobs'].includes(req.url)){
      if(active)return json(res,409,{error:'Aguarde ou cancele o job ativo.'})
      const auto=req.url==='/v1/auto-jobs'
      if(auto&&allowPaid!==true)return json(res,403,{error:'AutoEdit pago desabilitado no início do worker.'})
      const body=await parseBody(req)
      let input,assets
      try{
        if(auto){const a=validateAuto(body);input=a.request;assets=a.assets}
        else{input=validateManifest(body);assets=input.assets}
        for(const a of assets){
          if(a.path.split('/')[0].toLowerCase()==='.editup-ai-first')throw new Error('Mídia na área interna de jobs.')
          await resolveAsset(base,a.path)
        }
      }catch(e){if(e.status===403)throw e;throw bodyError('Manifesto/pedido ou mídia local inválidos. Use apenas caminhos relativos ao workspace autorizado.')}
      // No await between final admission check and reserve: concurrent requests cannot both launch.
      if(closing)return json(res,503,{error:'Worker encerrando.'})
      if(active)return json(res,409,{error:'Aguarde ou cancele o job ativo.'})
      if(jobs.size>=MAX_JOBS){
        const old=[...jobs.values()].find(j=>j!==active)
        if(old)jobs.delete(old.id)
      }
      const job={id:randomUUID(),controller:new AbortController(),events:[],cancellationRequested:false}
      mark(job,'running',auto?'analyze-and-plan':'ingest')
      jobs.set(job.id,job);active=job
      job.completion=launch(job,input,auto)
      return json(res,202,await snapshot(job))
    }
    const match=/^\/v1\/jobs\/([a-f0-9-]{36})(?:\/(cancel|timeline|video))?$/.exec(req.url||'')
    if(!match||!validId.test(match[1])||!jobs.has(match[1]))return json(res,404,{error:'Job desconhecido neste processo.'})
    const job=jobs.get(match[1]), action=match[2]
    if(req.method==='GET'&&!action)return json(res,200,await snapshot(job))
    if(req.method==='POST'&&action==='cancel'){
      if((req.headers['content-length']&&req.headers['content-length']!=='0')||req.headers['transfer-encoding'])throw bodyError('Cancelamento não aceita corpo.')
      if(job.status==='running'){job.cancellationRequested=true;job.controller.abort()}
      return json(res,202,await snapshot(job))
    }
    if(req.method==='GET'&&['timeline','video'].includes(action)){
      if(job.status!=='succeeded')return json(res,409,{error:'Artefatos não disponíveis antes da validação.'})
      if(action==='timeline')return json(res,200,job.timeline)
      const file=await resolveAsset(base,job.videoRel)
      const clientAbort=new AbortController()
      res.once('close',()=>clientAbort.abort())
      if((await stat(file)).size!==job.result.bytes || await hashFile(file,clientAbort.signal)!==job.result.sha256){
        return json(res,409,{error:'Artefato alterado após validação.'})
      }
      res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':job.result.bytes,
        'Content-Disposition':'attachment; filename="editup.mp4"'})
      await pipeline(createReadStream(file),res)
      return
    }
    return json(res,405,{error:'Método não permitido.'})
  }
  const server=http.createServer({maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000,keepAliveTimeout:3000},(req,res)=>{
    handle(req,res).catch(e=>{
      if(res.headersSent){res.destroy();return}
      if(res.destroyed)return
      json(res,e.status||500,{error:e.status?e.message:'Falha da operação local.'})
    })
  })
  server.maxConnections=32
  server.maxHeadersCount=40
  await new Promise((resolve,reject)=>{
    server.once('error',reject)
    server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve()})
  })
  host='127.0.0.1:'+server.address().port; endpoint='http://'+host
  return {endpoint,origin,token,allowPaid:allowPaid===true,
    async close(){
      closing=true
      active?.controller.abort()
      const pending=active?.completion
      await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})
      await pending
    }}
}
