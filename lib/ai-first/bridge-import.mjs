import {sha256} from '@noble/hashes/sha2.js'
import {bytesToHex} from '@noble/hashes/utils.js'
import {ASPECT_SIZES, makeProps} from '../engine/defaults.mjs'
import {hasAudioTrack} from '../audio-track.mjs'
import {validateManifest, assertAssetPath, assertId, TIMEBASE} from './manifest.mjs'
import {projectTimeline} from './timeline-bridge.mjs'

const MAX_JSON_BYTES = 2_000_000
const MAX_SOURCE_BYTES = 8 * 1024 ** 3
const ALLOWED_VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv)$/i

function requireThat(condition, message) {
  if (!condition) throw new Error(message)
}
function record(value, keys, message) {
  requireThat(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)), message)
}
function gridTick(seconds, fps) {
  requireThat(typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0, 'Tempo da timeline inválido')
  const frame = Math.round(seconds * fps)
  requireThat(Number.isSafeInteger(frame) && Math.abs(seconds * fps - frame) < 1e-7, 'Corte fora da grade de quadros')
  return frame * (TIMEBASE / fps)
}
// Structural comparison after JSON parsing. Refuse extras including code, URL, templates and unsupported edits.
function equal(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const ak = Object.keys(a), bk = Object.keys(b)
  return ak.length === bk.length && ak.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]))
}

/** Validate a generated timeline as data only, then reconstruct clips from its canonical cuts. */
export function parseTimeline(text) {
  requireThat(typeof text === 'string' && new TextEncoder().encode(text).length <= MAX_JSON_BYTES, 'Arquivo timeline.json inválido ou grande demais')
  let input
  try { input = JSON.parse(text) } catch { throw new Error('timeline.json não contém JSON válido') }
  record(input, ['projectId','revision','format','durationTicks','tracks','clips','markers','assets','requiresMediaRelink'], 'Estrutura de timeline incompatível')
  requireThat(input.requiresMediaRelink === true, 'Esta timeline não exige revinculação da mídia')
  record(input.format, ['fps','width','height','fit'], 'Formato da timeline inválido')
  const {fps} = input.format
  requireThat([24,25,30,50,60].includes(fps), 'FPS inválido')
  requireThat(Array.isArray(input.assets) && input.assets.length >= 1 && input.assets.length <= 32, 'Assets inválidos')
  requireThat(Array.isArray(input.clips) && input.clips.length >= 1 && input.clips.length <= 64, 'Clipes inválidos')
  requireThat(Array.isArray(input.tracks) && input.tracks.length === 2 && Array.isArray(input.markers) && input.markers.length === 0, 'Somente projeções de cortes AI-first desta versão são suportadas')
  const assets = input.assets.map(a => {
    record(a, ['id','path','hasAudio','duration','sha256'], 'Asset inválido ou sem hash; gere uma timeline atualizada')
    assertId(a.id); assertAssetPath(a.path)
    requireThat(!['project','engine','visualReview'].includes(a.id), 'ID de mídia reservado no editor atual')
    requireThat(typeof a.hasAudio === 'boolean' && Number.isFinite(a.duration) && a.duration > 0 && a.duration <= 24 * 3600, 'Metadados de mídia inválidos')
    requireThat(typeof a.sha256 === 'string' && /^[0-9a-f]{64}$/.test(a.sha256), 'Hash SHA-256 ausente ou inválido')
    return {id:a.id,path:a.path,hasAudio:a.hasAudio,duration:a.duration,sha256:a.sha256}
  })
  const observations = assets.map(a => ({id:a.id,hasAudio:a.hasAudio,durationSeconds:a.duration,sha256:a.sha256}))
  const picture = input.clips.filter(c => c?.kind === 'video')
  const cuts = picture.map(c => {
    requireThat(typeof c.id === 'string' && c.id.startsWith('v-') && c.id.length <= 77, 'ID de clipe incompatível com o editor atual')
    const start = gridTick(c.offset, fps)
    const length = gridTick(c.duration, fps)
    const a = assets.find(a => a.id === c.mediaId)
    requireThat(a && start + length <= Math.floor(a.duration * fps + 1e-6) * (TIMEBASE / fps), 'Corte excede a duração declarada da mídia')
    return {id:c.id.slice(2),assetId:c.mediaId,inTick:start,outTick:start + length}
  })
  const manifest = validateManifest({version:1,timebase:TIMEBASE,projectId:input.projectId,revision:input.revision,format:input.format,
    assets:assets.map(({id,path})=>({id,path})),cuts})
  const canonical = projectTimeline(manifest, observations)
  requireThat(equal(input, canonical), 'A timeline contém alterações ou dados não suportados; use a projeção original do job')
  return canonical
}

/** Incremental hashing, bounded memory even when local video is large. */
export async function hashSelectedFile(file, signal) {
  requireThat(file && Number.isSafeInteger(file.size) && file.size > 0 && file.size <= MAX_SOURCE_BYTES &&
    typeof file.slice === 'function', 'Arquivo original vazio ou fora do limite de 8 GiB')
  const hash = sha256.create()
  const chunk = 4 * 1024 * 1024
  for (let offset = 0; offset < file.size; offset += chunk) {
    signal?.throwIfAborted()
    hash.update(new Uint8Array(await file.slice(offset, offset + chunk).arrayBuffer()))
  }
  signal?.throwIfAborted()
  return bytesToHex(hash.digest())
}

/** Browser metadata probe, local object URL only. Revoke it in all outcomes. */
export async function probeSelectedVideo(file, signal) {
  signal?.throwIfAborted()
  const url = URL.createObjectURL(file)
  try {
    const duration = await new Promise((resolve,reject) => {
      const video = document.createElement('video')
      let timer
      const finish = (error, value) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        video.onloadedmetadata = video.onerror = null
        video.removeAttribute('src')
        video.load()
        error ? reject(error) : resolve(value)
      }
      const cancel = () => finish(new Error('Revinculação cancelada'))
      video.preload = 'metadata'
      video.onloadedmetadata = () => Number.isFinite(video.duration) && video.duration > 0 && video.videoWidth > 0 && video.videoHeight > 0
        ? finish(null, video.duration) : finish(new Error('Mídia de vídeo incompatível'))
      video.onerror = () => finish(new Error('O navegador não conseguiu decodificar esta mídia'))
      timer = setTimeout(() => finish(new Error('A leitura dos metadados excedeu 15 segundos')), 15_000)
      signal?.addEventListener('abort', cancel, {once:true})
      if (signal?.aborted) cancel()
      else video.src = url
    })
    signal?.throwIfAborted()
    // Probe audio independently; a matching hash proves file identity, not that
    // an untrusted timeline JSON truthfully describes its stream metadata.
    const hasAudio = await new Promise((resolve,reject)=>{
      const finish = (error,result) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort',cancel)
        error ? reject(error) : resolve(result)
      }
      const cancel = () => finish(new Error('Revinculação cancelada'))
      const timer = setTimeout(()=>finish(new Error('A leitura da faixa de áudio excedeu 15 segundos')),15_000)
      signal?.addEventListener('abort',cancel,{once:true})
      if(signal?.aborted)cancel()
      else hasAudioTrack(file).then(result=>finish(null,result),error=>finish(error))
    })
    signal?.throwIfAborted()
    requireThat(typeof hasAudio === 'boolean','Não foi possível confirmar o áudio desta mídia')
    return {duration,hasAudio}
  } finally { URL.revokeObjectURL(url) }
}

/**
 * Build a new saved studio payload; does not mutate active project, persist or upload video.
 * Exact file SHA-256 establishes file identity. The browser must also decode
 * each video's metadata and independently confirm duration and the audio track.
 * @param {any} timeline
 * @param {Map<string, File>} selected
 * @param {{probe?: (file: File, signal?: AbortSignal) => Promise<{duration:number,hasAudio:boolean}>, signal?:AbortSignal, onProgress?:(event:{assetId:string,phase:'hash'|'probe'})=>void}} [options]
 */
export async function prepareTimelineProject(timeline, selected, {probe = probeSelectedVideo, signal, onProgress} = {}) {
  // Re-validate even if the input was already parsed elsewhere.
  const plan = parseTimeline(JSON.stringify(timeline))
  requireThat(selected instanceof Map && selected.size === plan.assets.length, 'Selecione um original para cada ID de asset')
  const media = []
  for (const a of plan.assets) {
    signal?.throwIfAborted()
    const file = selected.get(a.id)
    requireThat(file && typeof file.name === 'string' && file.name.length <= 200 && ALLOWED_VIDEO_EXT.test(file.name),
      `Selecione um vídeo compatível com o editor para o asset ${a.id}`)
    onProgress?.({assetId:a.id,phase:'hash'})
    requireThat(await hashSelectedFile(file, signal) === a.sha256, `O arquivo selecionado não corresponde ao original do asset ${a.id} (SHA-256)`)
    onProgress?.({assetId:a.id,phase:'probe'})
    const observed = await probe(file, signal)
    requireThat(Number.isFinite(observed?.duration) && observed.duration > 0 &&
      Math.abs(observed.duration - a.duration) <= Math.max(0.1, 2 / plan.format.fps), `Duração incompatível para o asset ${a.id}`)
    requireThat(observed.hasAudio === a.hasAudio, 'Faixa de áudio incompatível para o asset '+a.id)
    media.push({id:a.id,name:file.name,kind:'video',duration:a.duration,hasAudio:a.hasAudio,file})
  }
  const {width:w,height:h,fps} = plan.format
  const aspect = Object.entries(ASPECT_SIZES).find(([key,size])=>key !== 'custom' && size.w === w && size.h === h)?.[0] ?? 'custom'
  // Keep actual browser-supported source name; never import thumb/src/code/URLs.
  const clips = plan.clips.map(c => ({
    id:c.id, trackId:c.trackId, name:media.find(a=>a.id===c.mediaId).name + (c.kind==='audio' ? ' · áudio' : ''),
    kind:c.kind, start:c.start, duration:c.duration, offset:c.offset, mediaId:c.mediaId,
    ...(c.linkId ? {linkId:c.linkId} : {}), keyframes:[], props:makeProps(),
  }))
  // Existing Remotion renderer limits clip names to 200 chars.
  for (const c of clips) c.name = c.name.slice(0,200)
  return {
    name:`AI-first ${plan.projectId} · rev ${plan.revision}`, aspect, fps, custom:{w,h},
    tracks:structuredClone(plan.tracks), clips, markers:[], media,
    sourceRevision:{projectId:plan.projectId,revision:plan.revision},
  }
}
