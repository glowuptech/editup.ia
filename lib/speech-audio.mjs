import {FPS,frames} from './timeline.mjs'

const sampleRate=16000
const windowSamples=320

export function silenceRanges(samples) {
  const ranges=[]
  let start=null
  for (let i=0;i<=samples.length;i+=windowSamples) {
    let energy=0
    const count=Math.min(windowSamples,samples.length-i)
    for (let j=i;j<i+count;j++) energy+=samples[j]**2
    if (count===windowSamples && energy/count<0.000063) {
      if (start===null) start=i
    } else if (start!==null) {
      if (i-start>=0.48*sampleRate) ranges.push({start:(start+0.12*sampleRate)/sampleRate,end:(i-0.12*sampleRate)/sampleRate})
      start=null
    }
  }
  return ranges
}

export function createWave(samples) {
  const bytes=new ArrayBuffer(44+samples.length*2)
  const view=new DataView(bytes)
  const mark=(offset,value)=>[...value].forEach((character,index)=>view.setUint8(offset+index,character.charCodeAt(0)))
  mark(0,'RIFF')
  view.setUint32(4,bytes.byteLength-8,true)
  mark(8,'WAVEfmt ')
  view.setUint32(16,16,true)
  view.setUint16(20,1,true)
  view.setUint16(22,1,true)
  view.setUint32(24,sampleRate,true)
  view.setUint32(28,sampleRate*2,true)
  view.setUint16(32,2,true)
  view.setUint16(34,16,true)
  mark(36,'data')
  view.setUint32(40,samples.length*2,true)
  samples.forEach((sample,index)=>view.setInt16(44+index*2,Math.round(Math.max(-1,Math.min(1,sample))*32767),true))
  return new Blob([bytes],{type:'audio/wav'})
}

export async function* speechAudio({clip,asset},signal) {
  const {Input,BlobSource,ALL_FORMATS,AudioBufferSink}=await import('mediabunny')
  const input=new Input({formats:ALL_FORMATS,source:new BlobSource(asset.file)})
  try {
    const track=await input.getPrimaryAudioTrack()
    if (!track) return
    if (!await track.canDecode()) throw Error('O navegador não consegue decodificar o áudio de '+asset.name+'.')
    const sink=new AudioBufferSink(track)
    const sourceStart=clip.sourceIn/FPS
    const limit=clip.length/FPS
    for (let offset=0;offset<limit;offset+=45) {
      signal.throwIfAborted()
      const duration=Math.min(45,limit-offset)
      const from=sourceStart+offset
      const until=from+duration
      const samples=new Float32Array(Math.ceil(duration*sampleRate))
      for await (const {buffer,timestamp} of sink.buffers(from,until)) {
        signal.throwIfAborted()
        const first=Math.max(0,Math.ceil((timestamp-from)*sampleRate))
        const last=Math.min(samples.length,Math.ceil((timestamp+buffer.duration-from)*sampleRate))
        const channels=Array.from({length:buffer.numberOfChannels},(_,index)=>buffer.getChannelData(index))
        for(let i=first;i<last;i++){
          const index=Math.min(buffer.length-1,Math.max(0,Math.floor((from+i/sampleRate-timestamp)*buffer.sampleRate)))
          let mixed=0
          for(const channel of channels)mixed+=channel[index]
          samples[i]=mixed/channels.length
        }
      }
      yield {audio:createWave(samples),duration,start:clip.start+frames(offset),silence:silenceRanges(samples)}
    }
  } finally {input.dispose()}
}
