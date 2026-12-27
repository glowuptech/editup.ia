import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {ffmpegPath} from './ffmpeg-tools.mjs'

const run=promisify(execFile)

export async function detectSilenceIfAvailable(wav,detector=detectSilence) {
  try {return await detector(wav)} catch {return []}
}

export async function detectSilence(wav){
  const dir=await mkdtemp(path.join(tmpdir(),'editup-silence-'))
  try{
    const source=path.join(dir,'speech.wav')
    await writeFile(source,Buffer.from(await wav.arrayBuffer()))
    const {stderr}=await run(ffmpegPath,['-hide_banner','-nostdin','-nostats','-i',source,
      '-af','silencedetect=n=-38dB:d=0.30','-f','null','-'],{timeout:15000,maxBuffer:1000000})
    const ranges=[]
    let start=null
    for(const line of stderr.split('\n')){
      const begin=line.match(/silence_start:\s*([\d.]+)/)
      const finish=line.match(/silence_end:\s*([\d.]+)/)
      if(begin)start=Number(begin[1])
      if(finish&&start!==null){
        const end=Number(finish[1])
        if(Number.isFinite(end)&&end>start)ranges.push({start,end})
        start=null
      }
    }
    return ranges
  }finally{await rm(dir,{recursive:true,force:true})}
}
