import {prepareLocalBrief} from './local-director.mjs'
import {planFromBrief} from './director.mjs'
import {runEditJob} from './job.mjs'
import {createRoleRouter} from './providers/router.mjs'

/** One local workflow; paid inference must be explicitly enabled by its caller. */
export async function runAutonomousEdit({root,request,jobId,allowPaid=false,signal,whisperOptions={},ffmpegPath,ffprobePath,dependencies={}}){
  if(allowPaid!==true)throw new Error('Autorize explicitamente a chamada paga antes de iniciar.')
  const prepare=dependencies.prepare ?? prepareLocalBrief
  const plan=dependencies.plan ?? planFromBrief
  const render=dependencies.render ?? runEditJob
  const router=dependencies.router ?? createRoleRouter({allowPaid:true,maxCalls:1,maxTotalOutputTokens:4096,maxTotalInputBytes:512*1024})
  signal?.throwIfAborted()
  const prepared=await prepare({root,request,signal,whisperOptions:{...whisperOptions,ffmpegPath,ffprobePath}})
  signal?.throwIfAborted()
  const planned=await plan({...prepared,router,signal})
  signal?.throwIfAborted()
  return render({root,manifest:planned.manifest,sourceHashes:prepared.sourceHashes,jobId,signal,ffmpegPath,ffprobePath,planning:{...planned.report,telemetry:router.snapshot()}})
}
