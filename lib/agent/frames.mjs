import {drawComposition} from '../composition/browser.mjs'

const MAX_W = 640

function loadVideo(asset) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'auto'
    video.playsInline = true
    video.crossOrigin = 'anonymous'
    video.onloadeddata = () => resolve(video)
    video.onerror = () => reject(new Error(`Não foi possível abrir ${asset.name}.`))
    video.src = asset.url
  })
}

function seek(video, time) {
  return new Promise(resolve => {
    const target = Math.min(Math.max(0, time), Math.max(0, (video.duration || time) - 0.05))
    if (Math.abs(video.currentTime - target) < 0.01) return resolve()
    const done = () => {video.removeEventListener('seeked', done);resolve()}
    video.addEventListener('seeked', done)
    video.currentTime = target
    setTimeout(done, 3000)
  })
}

function loadImage(asset) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`Não foi possível abrir ${asset.name}.`))
    image.src = asset.url
  })
}

const toJpeg = canvas => canvas.toDataURL('image/jpeg', 0.72)

/** Quadros reais de uma mídia importada, para o agente ver o conteúdo. */
export async function sampleMediaFrames(asset, times) {
  if (asset.kind === 'audio') throw new Error('Mídia de áudio não tem quadros.')
  const frames = []
  if (asset.kind === 'image') {
    const image = await loadImage(asset)
    const scale = Math.min(1, MAX_W / image.naturalWidth)
    const canvas = Object.assign(document.createElement('canvas'), {width: Math.round(image.naturalWidth * scale), height: Math.round(image.naturalHeight * scale)})
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    return [{t: 0, image: toJpeg(canvas)}]
  }
  const video = await loadVideo(asset)
  try {
    const scale = Math.min(1, MAX_W / video.videoWidth)
    const canvas = Object.assign(document.createElement('canvas'), {width: Math.round(video.videoWidth * scale), height: Math.round(video.videoHeight * scale)})
    const ctx = canvas.getContext('2d')
    for (const t of times.slice(0, 6)) {
      await seek(video, t)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      frames.push({t, image: toJpeg(canvas)})
    }
  } finally {
    video.removeAttribute('src');video.load()
  }
  return frames
}

function clipTransform(ctx, clip, width, height) {
  const p = clip.props
  ctx.translate(width / 2 + (p.x / 100) * width, height / 2 + (p.y / 100) * height)
  ctx.rotate((p.rotation * Math.PI) / 180)
  ctx.scale(p.scale / 100, p.scale / 100)
  ctx.globalAlpha = Math.max(0, Math.min(1, p.opacity / 100))
}

/** Renderiza o resultado da timeline (vídeo, imagens, legendas, texto e composições) em instantes específicos. */
export async function renderTimelineFrames(project, assets, times, dims) {
  const scale = Math.min(1, MAX_W / dims.w)
  const width = Math.round(dims.w * scale)
  const height = Math.round(dims.h * scale)
  const canvas = Object.assign(document.createElement('canvas'), {width, height})
  const ctx = canvas.getContext('2d')
  const byId = new Map(assets.map(a => [a.id, a]))
  const videos = new Map()
  const images = new Map()
  const errors = []
  const out = []
  try {
    for (const t of times.slice(0, 6)) {
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, width, height)
      // O primeiro item de `tracks` é a camada de cima na interface; desenhamos de baixo para cima.
      for (const track of [...project.tracks].reverse()) {
        if (track.hidden || track.kind === 'audio') continue
        const clip = project.clips.find(c => c.trackId === track.id && t >= c.start && t < c.start + c.duration)
        if (!clip) continue
        const local = t - clip.start
        ctx.save()
        ctx.scale(scale, scale)
        try {
          if (clip.code) {
            const message = drawComposition(ctx, {code: clip.code, params: clip.params ?? {}, t: local, duration: clip.duration, width: dims.w, height: dims.h, fps: project.fps})
            if (message) errors.push(`${clip.name}: ${message}`)
          } else if (clip.text) {
            clipTransform(ctx, clip, dims.w, dims.h)
            const size = clip.props.fontSize || 48
            ctx.font = `${clip.props.fontWeight || 700} ${size}px ${clip.props.fontFamily || 'sans-serif'}`
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.lineJoin = 'round'
            if (clip.props.stroke) {ctx.lineWidth = clip.props.stroke;ctx.strokeStyle = '#000';ctx.strokeText(clip.text, 0, 0)}
            ctx.fillStyle = clip.props.color || '#fff'
            ctx.fillText(clip.text, 0, 0)
          } else if (clip.mediaId) {
            const asset = byId.get(clip.mediaId)
            if (!asset) {errors.push(`${clip.name}: mídia ausente`);continue}
            clipTransform(ctx, clip, dims.w, dims.h)
            if (asset.kind === 'video') {
              if (!videos.has(asset.id)) videos.set(asset.id, await loadVideo(asset))
              const video = videos.get(asset.id)
              await seek(video, clip.offset + local * (clip.props.speed || 1))
              const fit = Math.min(dims.w / video.videoWidth, dims.h / video.videoHeight)
              ctx.drawImage(video, (-video.videoWidth * fit) / 2, (-video.videoHeight * fit) / 2, video.videoWidth * fit, video.videoHeight * fit)
            } else if (asset.kind === 'image') {
              if (!images.has(asset.id)) images.set(asset.id, await loadImage(asset))
              const image = images.get(asset.id)
              const fit = Math.min(dims.w / image.naturalWidth, dims.h / image.naturalHeight)
              ctx.drawImage(image, (-image.naturalWidth * fit) / 2, (-image.naturalHeight * fit) / 2, image.naturalWidth * fit, image.naturalHeight * fit)
            }
          }
        } finally {
          ctx.restore()
        }
      }
      out.push({t, image: toJpeg(canvas)})
    }
  } finally {
    for (const video of videos.values()) {video.removeAttribute('src');video.load()}
  }
  return {frames: out, errors}
}
