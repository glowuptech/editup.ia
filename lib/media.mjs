// Shared limits in binary units. These do not change the local FFmpeg limits.
export const GiB = 1024 ** 3
export const defaultLimit = 5 * GiB
export const partBytes = 4 * 1024 ** 2
export const mediaTypes = new Map([
  ['video/mp4','mp4'], ['video/quicktime','mov'], ['video/webm','webm'],
  ['video/x-m4v','m4v'], ['video/ogg','ogv'], ['video/x-matroska','mkv'],
  ['audio/mpeg','mp3'], ['audio/mp4','m4a'], ['audio/x-m4a','m4a'],
  ['audio/wav','wav'], ['audio/x-wav','wav'], ['audio/ogg','ogg'],
  ['audio/aac','aac'], ['audio/webm','webm'], ['audio/flac','flac'],
  ['image/jpeg','jpg'], ['image/png','png'], ['image/webp','webp'],
  ['image/gif','gif'], ['image/avif','avif']
])

export function formatSize(bytes) {
  const [scale,unit] = bytes >= GiB ? [GiB,'GiB'] : [1024**2,'MiB']
  return (bytes/scale).toLocaleString('pt-BR',{maximumFractionDigits:2})+' '+unit
}
