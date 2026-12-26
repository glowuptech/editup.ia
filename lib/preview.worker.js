import {Input, Output, BlobSource, Conversion, StreamTarget, WebMOutputFormat,
  MP4, QTFF, WEBM, MATROSKA} from 'mediabunny'

// Keep seekable WebM headers. The muxer can patch earlier chunks without
// flattening the entire proxy into one large JS ArrayBuffer.
async function encode(file) {
  const input = new Input({source:new BlobSource(file),formats:[MP4,QTFF,WEBM,MATROSKA]})
  try {
    const video = await input.getPrimaryVideoTrack()
    if (!video) throw Error('No video')
    const audio = await input.getPrimaryAudioTrack()
    const width = await video.getDisplayWidth()
    const height = await video.getDisplayHeight()
    const scale = Math.min(1,640/Math.max(width,height))
    const resized = value => Math.max(2,Math.round(value*scale/2)*2)
    let blob = new Blob()
    const target = new StreamTarget(new WritableStream({
      write({position,data}) {
        const gap = position>blob.size ? new Uint8Array(position-blob.size) : new Uint8Array()
        blob = new Blob([blob.slice(0,position), gap, data, blob.slice(position+data.byteLength)],
          {type:'video/webm'})
      }
    }),{chunked:true,chunkSize:2*1024**2})
    const output = new Output({format:new WebMOutputFormat(),target})
    const conversion = await Conversion.init({
      input,output,tracks:'primary',showWarnings:false,tags:{},
      video:{width:resized(width),height:resized(height),fit:'contain',
        codec:'vp8',bitrate:750000,keyFrameInterval:1,forceTranscode:true},
      audio:{codec:'opus',bitrate:96000}
    })
    if (!conversion.isValid || !conversion.utilizedTracks.includes(video) ||
        (audio && !conversion.utilizedTracks.includes(audio))) throw Error('Unsupported codec')
    let last = -1
    conversion.onProgress = fraction => {
      const progress = Math.floor(fraction*100)
      if (progress!==last) self.postMessage({progress})
      last = progress
    }
    await conversion.execute()
    return blob
  } finally { input.dispose() }
}

self.onmessage = async ({data})=>{
  try { self.postMessage({blob:await encode(data)}) }
  catch { self.postMessage({failed:true}) }
}
