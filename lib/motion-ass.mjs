import {FPS} from './timeline.mjs'
import {readMotionPlan} from './motion-plan.mjs'

const assColor=hex=>'&H00'+hex.slice(5,7)+hex.slice(3,5)+hex.slice(1,3)+'&'
const stamp=frames=>{
  const centiseconds=Math.round(frames*100/FPS)
  const seconds=Math.floor(centiseconds/100)
  return `${Math.floor(seconds/3600)}:${String(Math.floor(seconds/60)%60).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}.${String(centiseconds%100).padStart(2,'0')}`
}
const safeText=value=>value.replace(/[\\{}\r\n]/g,' ').replace(/\s+/g,' ').trim()
const style=(name,size,alignment,back='&H00000000&',border=1)=>
  `Style: ${name},DejaVu Sans,${size},&H00FFFFFF&,&H00FFFFFF&,&H00000000&,${back},-1,0,0,0,100,100,0,0,${border},2,1,${alignment},30,30,30,1`

export function motionAss(video,overlays,width,height){
  const out=[]
  const titleSize=Math.round(width*(height>width?.055:.045))
  const subSize=Math.round(width*(height>width?.032:.024))
  for(const overlay of overlays){
    const plan=readMotionPlan(overlay.motion,1800)
    for(const scene of plan.scenes){
      const absoluteStart=overlay.start+scene.start-overlay.sourceIn
      const absoluteEnd=absoluteStart+scene.length
      const start=Math.max(video.start,overlay.start,absoluteStart),end=Math.min(video.start+video.length,overlay.start+overlay.length,absoluteEnd)
      if(end-start<3)continue
      const p=assColor(plan.primary),s=assColor(plan.secondary)
      const x=scene.variant==='lower-third'||scene.variant==='split'?Math.round(width*.075):Math.round(width*.5)
      const y=scene.variant==='lower-third'?Math.round(height*.82):scene.variant==='caption'?Math.round(height*.88):Math.round(height*.43)
      const align=scene.variant==='lower-third'||scene.variant==='split'?4:5
      const title=scene.title&&safeText(scene.title)
      const subtitle=scene.subtitle&&safeText(scene.subtitle)
      const localStart=start-video.start,localEnd=end-video.start
      const timing=`Dialogue: 0,${stamp(localStart)},${stamp(localEnd)}`
      if(title){
        const size=scene.variant==='stat'?Math.round(titleSize*1.55):scene.variant==='caption'?Math.round(titleSize*.68):titleSize
        const motion=`{\\an${align}\\fs${size}\\1c${p}\\3c${s}\\move(${x},${y+Math.round(height*.025)},${x},${y},0,250)\\fad(140,150)}`
        out.push(`${timing},Title,,0,0,0,,${motion}${title}`)
      }
      if(subtitle){
        const subY=y+Math.round(height*(scene.variant==='stat'?.075:.06))
        out.push(`${timing},Sub,,0,0,0,,{\\an${align}\\fs${subSize}\\1c&H00FFFFFF&\\3c${s}\\move(${x},${subY+Math.round(height*.025)},${x},${subY},0,300)\\fad(170,150)}${subtitle}`)
      }
    }
  }
  if(!out.length)return ''
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${width}\nPlayResY: ${height}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n`+
    `[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n`+
    style('Title',titleSize,5)+`\n`+style('Sub',subSize,5)+`\n\n`+
    `[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n`+out.join('\n')+'\n'
}
