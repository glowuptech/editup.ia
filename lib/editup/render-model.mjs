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
