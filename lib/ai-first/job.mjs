import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {validateManifest,mediaRequest,durationTicks,TIMEBASE} from './manifest.mjs'
import {workspaceRoot,resolveAsset,hashFile,createJobDirectory,writeJSON,ensureDirectory} from './workspace.mjs'
import {projectTimeline} from './timeline-bridge.mjs'
import {createSkillRuntime} from './skills/runtime.mjs'
import {probeMedia,renderCutSequence} from './media/index.mjs'
import {inspectBlackFrames} from './media/quality.mjs'

/** Headless engine. No React, browser session, timeline state or network required. */
export async function runEditJob({root,manifest,jobId=randomUUID(),planning,sourceHashes,signal,ffmpegPath,ffprobePath,timeoutMs=30*60*1000}){
  const m=validateManifest(manifest)
  const base=await workspaceRoot(root)
  const dir=await createJobDirectory(base,jobId)
  const stateFile=path.join(dir,'state.json')
  const state={jobId,projectId:m.projectId,revision:m.revision,startedAt:new Date().toISOString(),status:'running',phase:'ingest',events:[]}
  const options={allowedRoot:base,ffmpegPath,ffprobePath,signal,timeoutMs}
  async function phase(name,status='running'){
    state.phase=name;state.status=status;state.updatedAt=new Date().toISOString()
    state.events.push({phase:name,status,at:state.updatedAt});await writeJSON(stateFile,state)
  }
  try{
    await writeJSON(path.join(dir,'manifest.json'),m)
    if(planning)await writeJSON(path.join(dir,'director.json'),planning)
    await phase('ingest')
    const assets=[], observations=[]
    for(const a of m.assets){
      signal?.throwIfAborted()
      if(a.path.split('/')[0].toLowerCase()==='.editup-ai-first')throw new Error('Use mídias de origem fora da área de trabalhos')
      const file=await resolveAsset(base,a.path)
      const hash=await hashFile(file,signal)
      if(sourceHashes && sourceHashes[a.id]!==hash)throw new Error('Mídia alterada após transcrição: '+a.id)
      const probe=await probeMedia(file,options)
      assets.push({id:a.id,path:file})
      observations.push({id:a.id,sha256:hash,durationSeconds:probe.durationSeconds,hasAudio:probe.hasAudio,width:probe.width,height:probe.height})
    }
    for(const cut of m.cuts){
      const obs=observations.find(o=>o.id===cut.assetId)
      if(cut.outTick>Math.floor(obs.durationSeconds*m.format.fps+1e-6)*(TIMEBASE/m.format.fps))throw new Error('Corte excede mídia: '+cut.id)
    }
    await writeJSON(path.join(dir,'observations.json'),observations)
    await phase('render')
    const skillRoot=await ensureDirectory(dir,'skills')
    const runtime=await createSkillRuntime({root:skillRoot,capabilities:['media.render'],skills:[{
      id:'media.cut',version:'1.0.0',requiredCapabilities:['media.render'],
      validateInput:validateManifest,
      validateOutput(value){
        if(!value||value.qa?.ok!==true||typeof value.sha256!=='string'||!Number.isInteger(value.durationFrames))throw new Error('Render não passou validação')
        return value
      },
      async execute(input,ctx){
        const outputPath=path.join(ctx.artifactDirectory,'render.mp4')
        const result=await renderCutSequence(mediaRequest(input,assets,outputPath),{...options,signal:ctx.signal})
        await ctx.registerArtifact('render.mp4',result.outputPath,{mediaType:'video/mp4'})
        return {sha256:result.sha256,durationFrames:result.durationFrames,qa:result.qa}
      }
    }]})
    const receipt=await runtime.run({skillId:'media.cut',runId:'render',input:m,signal,timeoutMs})
    if(receipt.status!=='succeeded')throw new Error('Skill render: '+receipt.status+'; consulte o recibo do job')
    await phase('validate')
    const artifact=receipt.artifacts.find(a=>a.name==='render.mp4')
    if(!artifact||artifact.sha256!==receipt.output.sha256||receipt.output.durationFrames!==durationTicks(m)/(TIMEBASE/m.format.fps))throw new Error('Artefato ou duração não corresponde ao manifesto')
    for(const a of assets){
      signal?.throwIfAborted()
      if(await hashFile(a.path,signal)!==observations.find(o=>o.id===a.id).sha256)throw new Error('Mídia de origem alterada durante render')
    }
    const outputPath=await resolveAsset(skillRoot,artifact.relativePath)
    if(await hashFile(outputPath,signal)!==artifact.sha256)throw new Error('Checksum de render incompatível')
    const blackFrames=await inspectBlackFrames(outputPath,{...options,timeoutMs:Math.min(timeoutMs,120000)})
    const qa={...receipt.output.qa,blackFrames,needsVisualReview:Boolean(blackFrames.warning)}
    await writeJSON(path.join(dir,'qa.json'),qa)
    await phase('bridge')
    const timeline=projectTimeline(m,observations)
    await writeJSON(path.join(dir,'timeline.json'),timeline)
    const result={jobId,manifestRevision:m.revision,durationFrames:receipt.output.durationFrames,video:path.relative(dir,outputPath).split(path.sep).join('/'),
      sha256:artifact.sha256,bytes:artifact.bytes,needsVisualReview:qa.needsVisualReview,qa:'qa.json',timeline:'timeline.json'}
    await writeJSON(path.join(dir,'result.json'),result)
    await phase('complete','succeeded')
    return {...result,jobDirectory:dir,outputPath}
  }catch(e){
    state.error=signal?.aborted?'Execução cancelada':String(e?.message??e).slice(0,500)
    await phase(state.phase,signal?.aborted?'cancelled':'failed')
    throw new Error('Job '+jobId+' '+state.status+': '+state.error,{cause:e})
  }
}
