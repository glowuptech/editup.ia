export function orderVisualClips(clips, tracks) {
  const order = new Map(tracks.map((track, index) => [track.id, index]))
  const hidden = new Set(tracks.filter(track => track.hidden).map(track => track.id))
  return clips
    .filter(clip => !hidden.has(clip.trackId) && ['video', 'image', 'motion', 'subtitle', 'effect'].includes(clip.kind))
    // Track arrays are top-to-bottom; later DOM layers paint above earlier ones.
    .sort((a, b) => (order.get(b.trackId) ?? -1) - (order.get(a.trackId) ?? -1) || a.start - b.start)
}

export function resolveOverlayText(clip) {
  if (typeof clip.text === 'string' && clip.text.trim()) return clip.text
  const legacyText = clip.props?.text
  if (typeof legacyText === 'string' && legacyText.trim()) return legacyText
  return clip.name
}

export function resolveClipPropsAtTime(clip, localTime) {
  const props = {...clip.props}
  const keyframes = Array.isArray(clip.keyframes) ? clip.keyframes : []
  const animatedProps = new Set(keyframes.map(keyframe => keyframe.prop))

  for (const prop of animatedProps) {
    if (typeof props[prop] !== 'number') continue
    const frames = keyframes
      .filter(keyframe => keyframe.prop === prop && Number.isFinite(keyframe.t) && Number.isFinite(keyframe.value))
      .sort((a, b) => a.t - b.t)
    if (!frames.length) continue
    if (localTime <= frames[0].t) {
      props[prop] = frames[0].value
      continue
    }
    const last = frames[frames.length - 1]
    if (localTime >= last.t) {
      props[prop] = last.value
      continue
    }
    for (let index = 0; index < frames.length - 1; index++) {
      const start = frames[index]
      const end = frames[index + 1]
      if (localTime >= start.t && localTime <= end.t) {
        const progress = (localTime - start.t) / (end.t - start.t || 1)
        props[prop] = start.value + (end.value - start.value) * progress
        break
      }
    }
  }

  return props
}
