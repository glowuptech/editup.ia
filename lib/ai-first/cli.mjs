import path from 'node:path'
import {lstat} from 'node:fs/promises'
import {runEditJob} from './job.mjs'
import {readJSON,resolveAsset,workspaceRoot} from './workspace.mjs'
import {planFromBrief} from './director.mjs'
import {createRoleRouter} from './providers/router.mjs'
import {validateManifest,TIMEBASE,assertId} from './manifest.mjs'
import {probeMedia} from './media/index.mjs'

const [cmd,root,file,arg,flag]=process.argv.slice(2)
const validRender=cmd==='render' && root && file && !flag && process.argv.length<=6
const validPrepare=cmd==='prepare' && root && file && !arg && process.argv.length===5
const validRun=cmd==='run' && root && file && arg && flag==='--allow-paid' && process.argv.length===7
const validAuto=cmd==='auto' && root && file && arg && flag==='--allow-paid' && process.argv.length===7
if(!validRender&&!validAuto&&!validPrepare&&!validRun){
  console.error('Uso: node lib/ai-first/cli.mjs render <workspace> <manifesto.json> [jobId]')
  console.error('     node lib/ai-first/cli.mjs prepare <workspace> <pedido.json>')
  console.error('     node lib/ai-first/cli.mjs run <workspace> <pedido.json> <jobId> --allow-paid')
  console.error('     node lib/ai-first/cli.mjs auto <workspace> <brief.json> <jobId> --allow-paid')
  console.error('auto envia apenas briefing/transcrição/IDs e tempos ao provedor escolhido; não envia os vídeos.')
  process.exitCode=2
}else {
  const abort=new AbortController()
  for(const event of ['SIGINT','SIGTERM'])process.once(event,()=>abort.abort())
  const options={signal:abort.signal,ffmpegPath:process.env.EDITUP_FFMPEG_PATH,ffprobePath:process.env.EDITUP_FFPROBE_PATH}
  try{
    const input=await readJSON(path.resolve(file))
    if(validRun){
      const base=await workspaceRoot(root)
      assertId(arg)
      try{await lstat(path.join(base,'.editup-ai-first','jobs',arg));throw new Error('Job ID já existe; escolha outro')}catch(e){if(e.code!=='ENOENT')throw e}
      const {runAutonomousEdit}=await import('./pipeline.mjs')
      const result=await runAutonomousEdit({root,request:input,jobId:arg,allowPaid:true,...options,
        whisperOptions:{pythonPath:process.env.EDITUP_WHISPER_PYTHON,modelPath:process.env.EDITUP_WHISPER_MODEL_PATH,modelSha256:process.env.EDITUP_WHISPER_MODEL_SHA256,device:process.env.EDITUP_WHISPER_DEVICE||'cpu'}})
      console.log(JSON.stringify(result,null,2))
    }else if(validPrepare){
      const {prepareLocalBrief}=await import('./local-director.mjs')
      const prepared=await prepareLocalBrief({root,request:input,signal:abort.signal,whisperOptions:{...options,pythonPath:process.env.EDITUP_WHISPER_PYTHON,modelPath:process.env.EDITUP_WHISPER_MODEL_PATH,modelSha256:process.env.EDITUP_WHISPER_MODEL_SHA256,device:process.env.EDITUP_WHISPER_DEVICE||'cpu'}})
      console.log(JSON.stringify(prepared,null,2))
    }else{
    let manifest=input, planning
    if(validAuto){
      const base=await workspaceRoot(root)
      assertId(arg)
      try{await lstat(path.join(base,'.editup-ai-first','jobs',arg));throw new Error('Job ID já existe; escolha outro')}catch(e){if(e.code!=='ENOENT')throw e}
      const candidates=validateManifest(input.manifest)
      // Validate source ranges BEFORE authorizing provider usage.
      for(const asset of candidates.assets){
        if(asset.path.split('/')[0].toLowerCase()==='.editup-ai-first')throw new Error('Mídia de origem inválida')
        const p=await probeMedia(await resolveAsset(base,asset.path),{...options,allowedRoot:base})
        const lastTick=Math.floor(p.durationSeconds*candidates.format.fps+1e-6)*(TIMEBASE/candidates.format.fps)
        if(candidates.cuts.some(c=>c.assetId===asset.id&&c.outTick>lastTick))throw new Error('Corte candidato excede mídia: '+asset.id)
      }
      const router=createRoleRouter({allowPaid:true,maxCalls:1,maxTotalOutputTokens:4096,maxTotalInputBytes:512*1024})
      const planned=await planFromBrief({...input,manifest:candidates,router,signal:abort.signal})
      manifest=planned.manifest;planning={...planned.report,telemetry:router.snapshot()}
    }
    const result=await runEditJob({root,manifest,sourceHashes:validAuto?input.sourceHashes:undefined,jobId:arg,planning,...options})
    console.log(JSON.stringify(result,null,2))
    }
  }catch(e){console.error(e.message);process.exitCode=1}
}
