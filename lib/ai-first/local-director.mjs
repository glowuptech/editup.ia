import {validateManifest,TIMEBASE,assertAssetPath,assertId} from './manifest.mjs'
import {workspaceRoot,resolveAsset,hashFile} from './workspace.mjs'
import {transcribeLocalWhisper} from './media/whisper.mjs'

/** No cloud use: local ASR produces bounded, timecoded candidates for the director. */
export async function prepareLocalBrief({root,request,whisperOptions={},signal}){
  const {projectId,revision,format,assets,brief,maxDurationTicks,language='auto'}=request
  assertId(projectId)
  if(!Array.isArray(assets)||!assets.length||assets.length>32)throw new Error('Forneça 1–32 mídias')
  // Validate format and IDs/paths before launching any subprocess.
  const initial=validateManifest({version:1,timebase:TIMEBASE,projectId,revision,format,assets,
    cuts:[{id:'preflight',assetId:assets[0].id,inTick:0,outTick:TIMEBASE/format?.fps}]})
  if(typeof brief!=='string'||!brief.trim()||brief.length>4000||!Number.isSafeInteger(maxDurationTicks)||maxDurationTicks< TIMEBASE/format.fps||maxDurationTicks>600*TIMEBASE)throw new Error('Briefing ou duração inválida')
  const base=await workspaceRoot(root), cuts=[],segments=[],sourceHashes={},step=TIMEBASE/format.fps
  for(const asset of initial.assets){
    signal?.throwIfAborted()
    assertAssetPath(asset.path)
    if(asset.path.split('/')[0].toLowerCase()==='.editup-ai-first')throw new Error('Mídia de origem inválida')
    const source=await resolveAsset(base,asset.path)
    const before=await hashFile(source,signal)
    const result=await transcribeLocalWhisper({assetId:asset.id,path:source,fps:format.fps,language},
      {...whisperOptions,allowedRoot:base,signal})
    if(await hashFile(source,signal)!==before)throw new Error('Mídia alterada durante transcrição: '+asset.id)
    sourceHashes[asset.id]=before
    for(const c of result.candidates){
      if(cuts.length===32)throw new Error('Mais de 32 trechos de fala; divida o material em lotes nesta fase')
      const id='take-'+(cuts.length+1)
      cuts.push({id,assetId:asset.id,inTick:c.startFrame*step,outTick:c.endFrame*step})
      segments.push({id,text:c.text})
    }
  }
  return {brief,maxDurationTicks,manifest:validateManifest({...initial,cuts}),segments,sourceHashes}
}
