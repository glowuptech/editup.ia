// Object-position expresses the offset as a percentage of the available crop.
export function focusPosition({x,y},width,height,aspect) {
  const [w,h]=aspect.split(':').map(Number)
  const ratio=w/h
  const source=width/height
  const visibleX=Math.min(1,ratio/source)
  const visibleY=Math.min(1,source/ratio)
  const position=(center,visible)=>visible===1?50:
    Math.round(100*Math.max(0,Math.min(1,(center-visible/2)/(1-visible))))
  return {cropX:position(x,visibleX),cropY:position(y,visibleY)}
}

export async function sampleFocusFrames(file,clip,signal) {
  const video=document.createElement('video')
  const url=URL.createObjectURL(file)
  video.muted=true
  video.preload='auto'
  function waitFor(event,action) {
    return new Promise((resolve,reject)=>{
      if (signal.aborted) return reject(signal.reason)
      const timeout=setTimeout(fail,6000)
      function cleanup() {
        clearTimeout(timeout)
        video.removeEventListener(event,done)
        video.removeEventListener('error',fail)
        signal.removeEventListener('abort',abort)
      }
      function done() {cleanup();resolve()}
      function fail() {cleanup();reject(Error('Não foi possível ler o clipe para encontrar o foco.'))}
      function abort() {cleanup();reject(signal.reason)}
      video.addEventListener(event,done,{once:true})
      video.addEventListener('error',fail,{once:true})
      signal.addEventListener('abort',abort,{once:true})
      action()
    })
  }
  try {
    await waitFor('loadeddata',()=>{video.src=url})
    const width=video.videoWidth,height=video.videoHeight
    if (!width || !height || !Number.isFinite(video.duration)) throw Error('O clipe não está disponível para análise.')
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,512/Math.max(width,height))
    canvas.width=Math.max(1,Math.round(width*scale))
    canvas.height=Math.max(1,Math.round(height*scale))
    const ctx=canvas.getContext('2d')
    if (!ctx) throw Error('O navegador não consegue extrair quadros.')
    const images=[]
    const fractions=clip.length<12?[0.5]:[0.2,0.5,0.8]
    for (const part of fractions) {
      signal.throwIfAborted()
      const time=Math.min(Math.max(0,video.duration-0.01),(clip.sourceIn+clip.length*part)/30)
      if (Math.abs(video.currentTime-time)>0.001) await waitFor('seeked',()=>{video.currentTime=time})
      ctx.drawImage(video,0,0,canvas.width,canvas.height)
      images.push(canvas.toDataURL('image/jpeg',0.68))
    }
    return {images,width,height}
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
