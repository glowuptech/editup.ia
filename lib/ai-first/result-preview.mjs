import {hashSelectedFile} from './bridge-import.mjs'

export function parseRenderResult(text){
  if(typeof text!=='string'||text.length>100000)throw new Error('Resultado inválido ou grande demais.')
  let r
  try{r=JSON.parse(text)}catch{throw new Error('O resultado não contém JSON válido.')}
  if(!r||typeof r!=='object'||Array.isArray(r)||typeof r.jobId!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(r.jobId)||
    typeof r.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.sha256)||!Number.isSafeInteger(r.bytes)||r.bytes<1||
    !Number.isSafeInteger(r.durationFrames)||r.durationFrames<1||typeof r.needsVisualReview!=='boolean')throw new Error('Resultado AI-first inválido.')
  return {jobId:r.jobId,sha256:r.sha256,bytes:r.bytes,durationFrames:r.durationFrames,needsVisualReview:r.needsVisualReview}
}
export async function verifyRenderFile(result,file,signal){
  if(!file||!file.name.toLowerCase().endsWith('.mp4')||file.size!==result.bytes)throw new Error('Selecione o MP4 correspondente ao resultado.')
  if(await hashSelectedFile(file,signal)!==result.sha256)throw new Error('O MP4 não corresponde ao hash do resultado.')
  return true
}
