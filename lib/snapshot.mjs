import {z} from 'zod'
import {sha256} from '@noble/hashes/sha2'
import {bytesToHex} from '@noble/hashes/utils'
import {mediaTypes} from './media.mjs'
import {FPS, TRACKS, duration, frames, end} from './timeline.mjs'
import {readTemplatePack} from './templates.mjs'

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const frame = z.int().min(0)
const label = z.string().min(1).max(1024)
const properties = z.object({
  text: z.string().max(1000), color: z.string().regex(/^#[a-f0-9]{6}$/i),
  scale: z.number().min(70).max(140), opacity: z.number().min(20).max(100),
  blur: z.number().min(0).max(12), posX: z.number().min(-25).max(25),
  fit: z.enum(['auto','cover','contain']), cropX: z.number().min(0).max(100), cropY: z.number().min(0).max(100),
  volume: z.number().min(0).max(100),
  easing: z.enum(['ease-in-out','ease-in','ease-out','linear'])
}).partial()

// Allowlist metadata in both directions. Never persist a File, URL or chat message.
const snapshot = z.object({
  schemaVersion: z.literal(1),
  at: frame, selected: id.nullable(),
  project: z.object({
    id, name: label.max(60), aspect: z.enum(['16:9','9:16','1:1']), mediaFit:z.enum(['cover','contain']).optional(), fps: z.literal(FPS),
    tracks: z.array(z.object({id, mute:z.boolean().optional(), lock:z.boolean().optional()})).length(TRACKS.length),
    clips: z.array(z.object({
      id, name: label, assetId: id.nullable(), track: id, start: frame, sourceIn: frame,
      length: frame.positive(), props: properties.optional(), templateId: id.optional()
    })).max(20000)
  }),
  assets: z.array(z.object({
    id, name: label, kind: z.enum(['image','video','audio']), duration: z.number().positive(),
    source: z.object({
      provider:z.literal('dropbox'), id:z.string().regex(/^id:[A-Za-z0-9_-]{1,200}$/),
      rev:z.string().regex(/^[a-f0-9]{1,100}$/i), space:z.uuid()
    }).optional(),
    blobType: z.string().refine(type=>mediaTypes.has(type)).optional(),
    size: z.int().positive(), digest: z.string().regex(/^[0-9a-f]{64}$/)
  })),
  installed: z.array(z.object({id, name: label, kind: id, text: z.string(), seconds:z.number()}))
})

export function readSnapshot(raw) {
  const data = snapshot.parse(raw)
  const {project, assets} = data
  if (assets.some(a=>a.blobType && !a.blobType.startsWith(a.kind+'/'))) throw Error('Versão incompatível.')
  const media = new Map(assets.map(asset => [asset.id,asset]))
  const last = new Map()
  const ids = new Set()
  const invalid = () => { throw Error('Versão incompatível.') }
  if (media.size !== assets.length) invalid()
  project.tracks = TRACKS.map(track => {
    const state = project.tracks.find(t => t.id === track.id)
    if (!state) invalid()
    return {...track,...state}
  })
  for (const c of [...project.clips].sort((a,b) => a.start-b.start)) {
    if (ids.has(c.id) || !TRACKS.some(t => t.id === c.track) ||
        !Number.isSafeInteger(end(c)) || c.start < (last.get(c.track) ?? 0)) invalid()
    if (c.track === 'video' || c.track === 'audio') {
      const asset = media.get(c.assetId)
      if (!asset || (asset.kind === 'audio') !== (c.track === 'audio') ||
          c.sourceIn+c.length > Math.max(1,frames(asset.duration))) invalid()
    } else if (c.assetId !== null) invalid()
    ids.add(c.id)
    last.set(c.track,end(c))
  }
  data.selected = ids.has(data.selected) ? data.selected : null
  data.at = Math.min(data.at,duration(project)-1)
  data.installed = data.installed.map(t => readTemplatePack({schemaVersion:1, templates:[t]})[0])
  return data
}

export async function fingerprint(file, {signal,progress}={}) {
  let bytes = 0
  const hash = sha256.create()
  const reader = file.stream().getReader()
  try {
    while (true) {
      signal?.throwIfAborted()
      const {value, done} = await reader.read()
      if (done) return bytesToHex(hash.digest())
      hash.update(value)
      bytes += value.byteLength
      progress?.(bytes/file.size)
    }
  } finally {
    reader.releaseLock()
  }
}

export async function makeSnapshot({project, assets, at, selected, installed}, name, {signal,progress}={}) {
  const metadata = []
  for (const {file, id, kind, duration, name, source} of assets) {
    metadata.push({id,kind,duration,name,source,size:file.size,digest:await fingerprint(file,{signal,progress:ratio=>progress?.(metadata.length,ratio)})})
  }
  return readSnapshot({schemaVersion:1,project:{...project,name},assets:metadata,at,selected,installed})
}

export async function relink(data, files) {
  const found = new Map()
  const sizes = new Set(data.assets.map(asset => asset.size))
  for (const file of files) {
    if (sizes.has(file.size)) found.set(await fingerprint(file),file)
  }
  const assets = data.assets.map(asset => ({...asset, file:found.get(asset.digest)}))
  const missing = assets.filter(asset => !asset.file).map(asset => asset.name)
  return missing.length ? {missing} : {session:{...data,assets}}
}
