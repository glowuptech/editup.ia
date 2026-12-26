import {z} from 'zod'

const color=z.string().regex(/^#[0-9a-f]{6}$/i)
const scene=z.object({
  start:z.int().nonnegative(),length:z.int().min(15).max(1800),
  title:z.string().max(90),subtitle:z.string().max(140),
  variant:z.enum(['impact','lower-third','split','caption','stat'])
}).strict()

export const motionPlanSchema=z.object({
  primary:color,secondary:color,scenes:z.array(scene).min(1).max(12)
}).strict()

export function readMotionPlan(raw,duration){
  const plan=motionPlanSchema.parse(raw)
  if(!Number.isSafeInteger(duration)||duration<15||duration>1800)throw Error('Duração do motion inválida.')
  const ordered=[...plan.scenes].sort((a,b)=>a.start-b.start)
  if(ordered.some((item,index)=>item.start+item.length>duration||
      (index>0&&ordered[index-1].start+ordered[index-1].length>item.start)))
    throw Error('As cenas do motion saem do vídeo ou se sobrepõem.')
  return {...plan,scenes:ordered}
}

export function activeMotionScene(plan,localFrame){
  return plan?.scenes.find(scene=>scene.start<=localFrame&&localFrame<scene.start+scene.length)||null
}
