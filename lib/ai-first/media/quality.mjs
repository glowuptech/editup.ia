import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import path from 'node:path'
import {realpath,stat} from 'node:fs/promises'
const run=promisify(execFile)

/** Detects fully/near black intervals in the rendered product. This is a
 * diagnostic only: intentional black sources cannot be distinguished here. */
export async function inspectBlackFrames(file,{allowedRoot,ffmpegPath,signal,timeoutMs=120000}){
  const root=await realpath(allowedRoot), resolved=await realpath(file), rel=path.relative(root,resolved)
  if(!rel||rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel)||!(await stat(resolved)).isFile())throw new Error('Vídeo fora do workspace')
  const {stderr}=await run(ffmpegPath||process.env.EDITUP_FFMPEG_PATH||'ffmpeg',
    ['-hide_banner','-nostats','-v','info','-xerror','-protocol_whitelist','file,pipe','-i',resolved,'-map','0:v:0','-an','-vf','blackdetect=d=0:pix_th=0.10:pic_th=0.98','-f','null','-'],
    {timeout:timeoutMs,signal,maxBuffer:8*1024*1024,windowsHide:true,shell:false,killSignal:'SIGKILL'})
  const intervals=[]
  for(const m of stderr.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)\s+black_duration:([\d.]+)/g)){
    const [start,end,duration]=m.slice(1).map(Number)
    if([start,end,duration].every(Number.isFinite))intervals.push({startSeconds:start,endSeconds:end,durationSeconds:duration})
  }
  return {method:'ffmpeg:blackdetect',intervals,warning:intervals.length>0?'Quadros pretos detectados; podem ser intencionais. Revisão visual necessária.':null}
}
