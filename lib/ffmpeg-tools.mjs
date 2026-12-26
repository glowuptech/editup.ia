import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'
import {existsSync} from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const run=promisify(execFile)
export const ffmpegPath=ffmpegStatic && existsSync(ffmpegStatic)?ffmpegStatic:'ffmpeg'
export const ffprobePath=ffprobeStatic?.path && existsSync(ffprobeStatic.path)?ffprobeStatic.path:'ffprobe'

export async function checkMediaTools(){
  const [ffmpeg,ffprobe,encoders]=await Promise.all([
    run(ffmpegPath,['-version'],{timeout:10000,maxBuffer:200000}),
    run(ffprobePath,['-version'],{timeout:10000,maxBuffer:200000}),
    run(ffmpegPath,['-hide_banner','-encoders'],{timeout:10000,maxBuffer:1000000})
  ])
  if(!/\blibx264\b/.test(encoders.stdout)||!/\baac\b/.test(encoders.stdout))
    throw Error('FFmpeg precisa dos codificadores libx264 e AAC.')
  return {ffmpeg:ffmpeg.stdout.split('\n')[0],ffprobe:ffprobe.stdout.split('\n')[0],
    ffmpegPath,ffprobePath}
}
