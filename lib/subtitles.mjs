import {FPS, applyOperation, end, frames, uid} from './timeline.mjs'

export const maxSubtitleBytes = 2 * 1024 * 1024
const maxCues = 2000
const timing = /^(\d{2,}:\d{2}:\d{2}[,.]\d{3})[ \t]+-->[ \t]+(\d{2,}:\d{2}:\d{2}[,.]\d{3})$/

function readTimecode(value) {
  const [hours, minutes, seconds, ms] = value.split(/[:,.]/).map(Number)
  if (hours > 999 || minutes > 59 || seconds > 59) throw Error('Horário fora do intervalo suportado.')
  return frames(hours * 3600 + minutes * 60 + seconds + ms / 1000)
}

export function parseSrt(raw) {
  const source = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  if (!source) throw Error('O arquivo SRT está vazio.')
  const blocks = source.split(/\n(?:[ \t]*\n)+/)
  if (blocks.length > maxCues) throw Error('Importe até 2.000 legendas por arquivo.')
  return blocks.map((block, index) => {
    const [number, time, ...lines] = block.split('\n')
    const match = time?.trim().match(timing)
    const text = lines.join('\n').trim()
    if (!/^\d+$/.test(number.trim()) || !match || !text || text.length > 1000 || text.includes('\uFFFD')) {
      throw Error('Bloco '+(index + 1)+' inválido. Use SRT em UTF-8 com até 1.000 caracteres por legenda.')
    }
    const start = readTimecode(match[1])
    const length = readTimecode(match[2]) - start
    if (length < 1) throw Error('Bloco '+(index + 1)+' tem duração inferior a um frame na timeline.')
    return {start,length,text}
  }).sort((a,b)=>a.start-b.start)
}

export function addSubtitles(project, cues) {
  if (project.clips.length + cues.length > 20000) throw Error('O projeto suporta até 20.000 clipes.')
  return cues.reduce((next, cue, index)=>applyOperation(next,{type:'add',clip:{
    id:uid(), track:'caption', assetId:null, start:cue.start, sourceIn:0, length:cue.length,
    name:'Legenda '+(index + 1), props:{text:cue.text}
  }}),project)
}

export function subtitleTimecode(frame, separator=',') {
  const ms = Math.round(frame * 1000 / FPS)
  const clock = [Math.floor(ms / 3600000),Math.floor(ms / 60000) % 60,Math.floor(ms / 1000) % 60]
    .map(part=>String(part).padStart(2,'0')).join(':')
  return clock + separator + String(ms % 1000).padStart(3,'0')
}

export function exportSubtitles(project, format) {
  const vtt = format==='vtt'
  const separator = vtt ? '.' : ','
  const cues = project.clips.filter(clip=>clip.track==='caption').sort((a,b)=>a.start-b.start)
  const blocks = cues.map((clip,index)=>{
    const text=(clip.props?.text || clip.name).replace(/\r\n?/g,'\n').split('\n').filter(line=>line.trim()).join('\n') || clip.name
    const timing=subtitleTimecode(clip.start,separator)+' --> '+subtitleTimecode(end(clip),separator)
    return (vtt ? '' : (index + 1)+'\n') + timing + '\n' +
      (vtt ? text.replace(/[&<>]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[char]) : text)
  })
  return (vtt ? 'WEBVTT\n\n' : '') + blocks.join('\n\n') + (blocks.length?'\n':'')
}
