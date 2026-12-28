export function videoOutputMuted(clip, clips, masterMuted = false) {
  if (masterMuted) return true
  return Boolean(clip.linkId && clips.some(other =>
    other.id !== clip.id && other.kind === 'audio' && other.linkId === clip.linkId
  ))
}

export function linearVolume(decibels) {
  return Math.max(0, Math.min(1, 10 ** (decibels / 20)))
}
