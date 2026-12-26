import {z} from 'zod'
import {FPS,frames,uid} from './timeline.mjs'

export const sceneFields = {
  text:'Texto e sobreposições',
  motion:'Movimento e efeitos',
  transition:'Transição de entrada',
  sound:'Eventos sonoros'
}
const annotation = z.string().max(1000)
const sceneSchema = z.object({
  id:z.string().min(1).max(100),
  startFrame:z.int().nonnegative(),
  text:annotation,motion:annotation,transition:annotation,sound:annotation
}).strict()
const schema = z.object({
  schemaVersion:z.literal(1),
  kind:z.literal('editup-scene-map'),
  fps:z.literal(FPS),
  source:z.object({
    name:z.string().min(1).max(1024),
    durationFrames:z.int().positive(),
    width:z.int().positive(),
    height:z.int().positive()
  }).strict(),
  endFrame:z.int().positive(),
  scenes:z.array(sceneSchema).min(1).max(1800)
}).strict()

function emptyScene(startFrame) {
  return {id:uid(),startFrame,text:'',motion:'',transition:'',sound:''}
}

export function readSceneMap(value) {
  const map = schema.parse(value)
  const {scenes,endFrame,source} = map
  if (endFrame>source.durationFrames || endFrame-scenes[0].startFrame>60*FPS
    || scenes.at(-1).startFrame>=endFrame
    || scenes.some((scene,index)=>index>0 && scene.startFrame<=scenes[index-1].startFrame)
    || new Set(scenes.map(scene=>scene.id)).size!==scenes.length) {
    throw Error('O mapa contém cenas ou limites de tempo inválidos.')
  }
  return map
}

export function createSceneMap(source,{start,end,cuts}) {
  const first = frames(start)
  const endFrame = frames(end)
  const boundaries = [...new Set(cuts.map(cut=>frames(cut.seconds)))]
    .filter(frame=>frame>first && frame<endFrame).sort((a,b)=>a-b)
  return readSceneMap({
    schemaVersion:1,kind:'editup-scene-map',fps:FPS,source,endFrame,
    scenes:[first,...boundaries].map(emptyScene)
  })
}

export function moveSceneStart(map,index,frame) {
  if (index<1 || index>=map.scenes.length || !Number.isSafeInteger(frame)
    || frame<=map.scenes[index-1].startFrame
    || frame>=(map.scenes[index+1]?.startFrame ?? map.endFrame)) {
    throw Error('Posicione o corte entre os cortes vizinhos.')
  }
  return {...map,scenes:map.scenes.map((scene,i)=>i===index?{...scene,startFrame:frame}:scene)}
}

export function insertSceneCut(map,frame) {
  const first = map.scenes[0].startFrame
  if (!Number.isSafeInteger(frame) || frame<=first || frame>=map.endFrame
    || map.scenes.some(scene=>scene.startFrame===frame)) {
    throw Error('Posicione o vídeo dentro de uma cena, longe dos cortes existentes.')
  }
  return {...map,scenes:[...map.scenes,emptyScene(frame)].sort((a,b)=>a.startFrame-b.startFrame)}
}

export function removeSceneCut(map,index) {
  if (index<1 || index>=map.scenes.length) throw Error('Selecione um corte interno.')
  const scenes = [...map.scenes]
  const previous = {...scenes[index-1]}
  for (const field of Object.keys(sceneFields)) {
    previous[field] = [previous[field],scenes[index][field]].filter(Boolean).join('\n')
    if (previous[field].length>1000) throw Error('Reduza as notas antes de unir essas cenas.')
  }
  scenes.splice(index-1,2,previous)
  return {...map,scenes}
}
