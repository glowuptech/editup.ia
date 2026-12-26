export const paneMinimums = [150,240,210,280]
export const timelineMinimum = 180
const key = 'editup-workspace-layout-v4'
const validRatios=value=>Array.isArray(value) && value.length===paneMinimums.length &&
  value.every(ratio=>Number.isFinite(ratio)&&ratio>0&&ratio<=1)


export function readWorkspaceLayout(storage) {
  try {
    const value=JSON.parse((storage ?? globalThis.localStorage).getItem(key))
    if (!value || typeof value!=='object') return {}
    const ratios=validRatios(value.ratios)?value.ratios:undefined
    const timeline=Number.isFinite(value.timeline)&&value.timeline>=timelineMinimum ? value.timeline : undefined
    return {ratios,timeline,...(validRatios(value.portraitRatios)?{portraitRatios:value.portraitRatios}:{})}
  } catch {return {}}
}

export function saveWorkspaceLayout(layout,storage) {
  try {(storage ?? globalThis.localStorage).setItem(key,JSON.stringify(layout))} catch {}
}

export function fitPanes(ratios,width) {
  const minimum=paneMinimums.reduce((sum,value)=>sum+value,0)
  if (width<minimum) return paneMinimums
  const supported=ratios.map((ratio,index)=>Math.max(0,ratio*width-paneMinimums[index]))
  const weight=supported.reduce((sum,value)=>sum+value,0)
  return paneMinimums.map((value,index)=>value+(width-minimum)*(weight?supported[index]/weight:1/paneMinimums.length))
}

export function dragPane(widths,index,delta) {
  const next=[...widths]
  const movement=Math.min(widths[index+1]-paneMinimums[index+1],
    Math.max(paneMinimums[index]-widths[index],delta))
  next[index]+=movement
  next[index+1]-=movement
  return next
}

export function timelineHeight(value,workspaceHeight) {
  return Math.min(Math.max(timelineMinimum,workspaceHeight-58-29-250),Math.max(timelineMinimum,value))
}

export function defaultTimelineHeight(workspaceHeight) {
  return timelineHeight(Math.max(260,Math.round(workspaceHeight*0.34)),workspaceHeight)
}
