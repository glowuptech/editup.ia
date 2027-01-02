export const TIMEBASE = 90_000
export const VERSION = 1
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/
const fpsSet = new Set([24,25,30,50,60])
export function assertId(id) {
  if (typeof id !== 'string' || !idPattern.test(id)) throw new Error('Identificador inválido')
  return id
}
export function assertAssetPath(p) {
  if (typeof p !== 'string' || p.length > 500 || /[\\:\x00-\x1f]/.test(p) || p.startsWith('/')) throw new Error('Use caminho relativo ao workspace, com barras /')
  if (p.split('/').some(x => !x || x === '.' || x === '..' || /[. ]$/.test(x) || /[<>|"*?]/.test(x) || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(x))) throw new Error('Caminho inválido ou incompatível com Windows')
  return p
}
function object(v,keys,label) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some(k=>!keys.includes(k))) throw new Error(label + ' inválido')
}
function integer(v,min,max,label) {
  if (!Number.isSafeInteger(v) || v<min || v>max) throw new Error(label + ' inválido')
  return v
}
export function validateManifest(m) {
  object(m,['version','timebase','projectId','revision','format','assets','cuts'],'Manifesto')
  if(m.version!==VERSION||m.timebase!==TIMEBASE)throw new Error('Versão ou timebase incompatível')
  assertId(m.projectId); integer(m.revision,1,1_000_000,'Revisão')
  object(m.format,['fps','width','height','fit'],'Formato')
  const {fps,width,height,fit}=m.format
  if(!fpsSet.has(fps)||fit!=='cover')throw new Error('Formato: fps 24/25/30/50/60 e fit cover')
  for(const n of [width,height])if(integer(n,16,3840,'Dimensão')%2)throw new Error('Dimensões devem ser pares')
  if(width*height>3840*2160)throw new Error('Resolução excede limite')
  if(!Array.isArray(m.assets)||!m.assets.length||m.assets.length>32)throw new Error('Assets: 1 a 32')
  const assets=new Set()
  for(const a of m.assets){
    object(a,['id','path'],'Asset'); assertId(a.id); assertAssetPath(a.path)
    if(['project','engine','visualReview'].includes(a.id))throw new Error('ID de mídia reservado')
    if(assets.has(a.id))throw new Error('Asset duplicado'); assets.add(a.id)
  }
  if(!Array.isArray(m.cuts)||!m.cuts.length||m.cuts.length>32)throw new Error('Cortes: 1 a 32')
  const cuts=new Set(), step=TIMEBASE/fps; let total=0
  for(const c of m.cuts){
    object(c,['id','assetId','inTick','outTick'],'Corte')
    assertId(c.id); if(c.id.length>75)throw new Error('ID de corte excede limite do editor'); if(cuts.has(c.id)||!assets.has(c.assetId))throw new Error('Corte duplicado ou referência inexistente'); cuts.add(c.id)
    integer(c.inTick,0,24*3600*TIMEBASE,'In'); integer(c.outTick,c.inTick+step,24*3600*TIMEBASE,'Out')
    if(c.inTick%step||c.outTick%step)throw new Error('Corte fora da grade de frames')
    total+=c.outTick-c.inTick
    if(total>600*TIMEBASE)throw new Error('Duração de saída excede 10 minutos nesta versão')
  }
  return structuredClone(m)
}
export function mediaRequest(manifest, assets, outputPath){
  const m=validateManifest(manifest), k=TIMEBASE/m.format.fps
  return {...m.format,assets,cuts:m.cuts.map(c=>({assetId:c.assetId,startFrame:c.inTick/k,endFrame:c.outTick/k})),outputPath}
}
export function durationTicks(m){return validateManifest(m).cuts.reduce((s,c)=>s+c.outTick-c.inTick,0)}
