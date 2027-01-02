import { parseArgs } from 'node:util'
import { startLocalWorker } from './index.mjs'
try {
  const {values}=parseArgs({options:{root:{type:'string'},origin:{type:'string'},port:{type:'string',default:'4317'},'allow-paid':{type:'boolean',default:false}}})
  if(!values.root||!values.origin)throw new Error('Uso: node lib/ai-first/worker/cli.mjs --root <workspace-absoluto> --origin http://localhost:3000 [--port 4317] [--allow-paid]')
  const worker=await startLocalWorker({root:values.root,origin:values.origin,port:Number(values.port),allowPaid:values['allow-paid'],
    whisperOptions:{pythonPath:process.env.EDITUP_WHISPER_PYTHON,modelPath:process.env.EDITUP_WHISPER_MODEL_PATH,modelSha256:process.env.EDITUP_WHISPER_MODEL_SHA256,device:process.env.EDITUP_WHISPER_DEVICE||'cpu'}})
  // Token only in the local terminal at startup. Never returned by HTTP, URL or persisted to disk.
  console.log(JSON.stringify({endpoint:worker.endpoint,origin:worker.origin,token:worker.token,allowPaid:worker.allowPaid}))
  let closing=false
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{if(!closing){closing=true;await worker.close()}})
}catch(e){console.error(e.message);process.exitCode=1}
