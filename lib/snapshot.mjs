import {z} from 'zod'
import {sha256} from '@noble/hashes/sha2'
import {bytesToHex} from '@noble/hashes/utils'
import {mediaTypes} from './media.mjs'
import {FPS, TRACKS, MAX_TRACKS, duration, frames, end} from './timeline.mjs'
import {readTemplatePack} from './templates.mjs'
import {motionPlanSchema,readMotionPlan} from './motion-plan.mjs'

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
    tracks: z.array(z.object({id, type:z.enum(['video','audio','motion','caption']).optional(),
      name:label.max(80).optional(), mute:z.boolean().optional(), lock:z.boolean().optional()})).min(TRACKS.length).max(MAX_TRACKS),
    clips: z.array(z.object({
      id, name: label, assetId: id.nullable(), track: id, start: frame, sourceIn: frame,
      length: frame.positive(), linkId:id.optional(), audioSeparated:z.boolean().optional(), props: properties.optional(), templateId: id.optional(),
      motion:motionPlanSchema.optional()
    })).max(20000)
  }),
  assets: z.array(z.object({
    id, name: label, kind: z.enum(['image','video','audio']), duration: z.number().positive(), hasAudio:z.boolean().optional(),
    source: z.object({
      provider:z.literal('dropbox'), id:z.string().regex(/^id:[A-Za-z0-9_-]{1,200}$/),
      rev:z.string().regex(/^[a-f0-9]{1,100}$/i), space:z.uuid()
    }).optional(),
    blobType: z.string().refine(type=>mediaTypes.has(type)).optional(),
    size: z.int().positive(), digest: z.string().regex(/^[0-9a-f]{64}$/)
  })),
  installed: z.array(z.object({id, name: label, kind: id, text: z.string(), seconds:z.number(),
    sourceCode:z.string().max(120000).optional(), prompt:z.string().max(120000).optional(),
    previewData:z.string().max(200000).optional(),previewAssetId:id.optional()}))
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
  if(data.installed.some(t=>t.previewAssetId&&media.get(t.previewAssetId)?.kind!=='video'))invalid()
  const tracks=new Map()
  project.tracks=project.tracks.map(state=>{
    const base=TRACKS.find(t=>t.id===state.id)
    const model=base || TRACKS.find(t=>t.type===state.type)
    if (!model || tracks.has(state.id) || (base && state.type && state.type!==base.type)
      || (!base && (!state.name || state.type==='caption'))) invalid()
    const track={...model,...state,type:model.type}
    tracks.set(track.id,track)
    return track
  })
  if (TRACKS.some(track=>!tracks.has(track.id))) invalid()
  const links=new Map()
  for (const c of [...project.clips].sort((a,b) => a.start-b.start)) {
    const type=tracks.get(c.track)?.type
    if (ids.has(c.id) || !type || (c.audioSeparated && type!=='video') ||
        !Number.isSafeInteger(end(c)) || c.start < (last.get(c.track) ?? 0)) invalid()
    if (type==='video' || type==='audio') {
      const asset = media.get(c.assetId)
      const compatible=type==='video' ? ['video','image'].includes(asset?.kind) :
        asset?.kind==='audio'||(asset?.kind==='video'&&asset.hasAudio!==false)
      if (!compatible || c.sourceIn+c.length>Math.max(1,frames(asset.duration))) invalid()
    } else if (c.assetId!==null) invalid()
    if(c.motion && (type!=='motion' || !c.templateId))invalid()
    if(c.motion)try{c.motion=readMotionPlan(c.motion,1800)}catch{invalid()}
    if (c.linkId) links.set(c.linkId,[...(links.get(c.linkId)||[]),c])
    ids.add(c.id)
    last.set(c.track,end(c))
  }
  for (const pair of links.values()) {
    const picture=pair.find(c=>tracks.get(c.track).type==='video')
    const sound=pair.find(c=>tracks.get(c.track).type==='audio')
    if (pair.length!==2 || !picture?.audioSeparated || !sound ||
      media.get(picture.assetId)?.kind!=='video' ||
      ['assetId','start','sourceIn','length'].some(key=>picture[key]!==sound[key])) invalid()
  }
  data.selected = ids.has(data.selected) ? data.selected : null
  data.at = Math.min(data.at,duration(project)-1)
  data.installed = data.installed.map(t => readTemplatePack({schemaVersion:t.sourceCode===undefined?1:2, templates:[t]})[0])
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
  for (const {file, id, kind, duration, name, source, hasAudio} of assets) {
    metadata.push({id,kind,duration,name,source,hasAudio,size:file.size,digest:await fingerprint(file,{signal,progress:ratio=>progress?.(metadata.length,ratio)})})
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
