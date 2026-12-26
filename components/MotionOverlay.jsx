import {activeMotionScene} from '../lib/motion-plan.mjs'

const clamp=value=>Math.max(0,Math.min(1,value))
const ease=value=>1-(1-clamp(value))**3

export default function MotionOverlay({plan,frame}){
  const scene=activeMotionScene(plan,frame)
  if(!scene)return null
  const local=frame-scene.start
  const entrance=ease(local/12)
  const exit=clamp((scene.length-local)/9)
  const opacity=Math.min(entrance,exit)
  const accent={background:plan.primary,color:'#101323'}
  const textStyle={opacity,transform:`translateY(${Math.round((1-entrance)*28)}px) scale(${(0.94+entrance*.06).toFixed(3)})`}
  const isBottom=['lower-third','caption'].includes(scene.variant)
  return <div className={'generated-motion generated-motion-'+scene.variant} aria-label="Motion gerado" style={{'--motion-primary':plan.primary,'--motion-secondary':plan.secondary}}>
    <div className="generated-motion-content" style={textStyle}>
      {scene.variant==='split'&&<span className="generated-motion-stripe" style={accent}/>}
      <div className="generated-motion-copy">
        {scene.variant==='lower-third'&&<span className="generated-motion-rule" style={accent}/>}
        {scene.title&&<strong>{scene.title}</strong>}
        {scene.subtitle&&<small>{scene.subtitle}</small>}
      </div>
      {!isBottom&&scene.variant!=='split'&&<span className="generated-motion-rule" style={accent}/>}
    </div>
  </div>
}
