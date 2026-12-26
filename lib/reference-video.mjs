// Samples measure visual change. Scores are heuristics, not a scene classifier.
export function frameDifference(previous, current) {
  let difference = 0
  for (let i = 0; i < current.length; i += 4) {
    difference += Math.abs(previous[i] - current[i])
      + Math.abs(previous[i + 1] - current[i + 1])
      + Math.abs(previous[i + 2] - current[i + 2])
  }
  return difference / (current.length / 4 * 3 * 255)
}

export function suggestCuts(samples, threshold = 0.20) {
  const peaks = samples.filter((sample, index) => sample.score >= threshold
    && sample.score > (samples[index - 1]?.score ?? 0)
    && sample.score >= (samples[index + 1]?.score ?? 0))
  const cuts = []
  for (const peak of peaks) {
    const previous = cuts.at(-1)
    if (!previous || peak.seconds - previous.seconds >= 0.5) cuts.push(peak)
    else if (peak.score > previous.score) cuts[cuts.length - 1] = peak
  }
  return cuts
}

function seek(video, seconds, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const timeout = setTimeout(fail, 5000)
    function cleanup() {
      clearTimeout(timeout)
      video.removeEventListener('seeked', done)
      video.removeEventListener('error', fail)
      signal.removeEventListener('abort', abort)
    }
    function done() { cleanup(); resolve() }
    function fail() { cleanup(); reject(Error('Não foi possível ler um quadro da referência.')) }
    function abort() { cleanup(); reject(signal.reason) }
    video.addEventListener('seeked', done)
    video.addEventListener('error', fail)
    signal.addEventListener('abort', abort, {once:true})
    video.currentTime = seconds
  })
}

export async function scanReference(video, {start, length, signal, onProgress}) {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 36
  const context = canvas.getContext('2d',{willReadFrequently:true})
  if (!context) throw Error('A análise de quadros não está disponível neste navegador.')
  const samples = []
  let previous
  const end = Math.min(video.duration,start + length)
  const count = Math.ceil((end - start) * 4)
  for (let i = 0; i < count; i++) {
    signal.throwIfAborted()
    const seconds = start + i / 4
    if (video.currentTime !== seconds || video.readyState < 2) await seek(video, seconds, signal)
    context.drawImage(video,0,0,canvas.width,canvas.height)
    const pixels = context.getImageData(0,0,canvas.width,canvas.height).data
    if (previous) samples.push({seconds,score:frameDifference(previous,pixels)})
    previous = pixels
    onProgress(i + 1,count)
  }
  return {start,end,cuts:suggestCuts(samples)}
}
