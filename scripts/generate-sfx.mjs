// Sintetiza os efeitos e bases musicais originais com FFmpeg. Execute: node scripts/generate-sfx.mjs
import {mkdir} from 'node:fs/promises'
import path from 'node:path'
import {ffmpegPath} from '../lib/ffmpeg-tools.mjs'
import {run} from '../lib/autoedit/analyze-node.mjs'

const out = path.join(process.cwd(), 'public', 'sfx')
await mkdir(out, {recursive: true})
const R = 44100

const specs = {
  'whoosh-soft': {d: 0.6, src: `anoisesrc=d=0.6:c=pink:r=${R}:a=0.9`, af: 'bandpass=f=900:width_type=h:w=1400,afade=t=in:d=0.28,afade=t=out:st=0.28:d=0.32,lowpass=f=5000,volume=1.6'},
  'whoosh-fast': {d: 0.35, src: `anoisesrc=d=0.35:c=white:r=${R}:a=0.9`, af: 'bandpass=f=2400:width_type=h:w=2600,afade=t=in:d=0.15,afade=t=out:st=0.15:d=0.2,volume=1.3'},
  pop: {d: 0.18, src: `aevalsrc='sin(2*PI*(900-3200*t)*t)*exp(-t*28)':d=0.18:s=${R}`, af: 'volume=0.9'},
  click: {d: 0.1, src: `aevalsrc='(sin(2*PI*2400*t)+0.4*sin(2*PI*4800*t))*exp(-t*90)':d=0.1:s=${R}`, af: 'volume=0.7'},
  ding: {d: 0.7, src: `aevalsrc='(sin(2*PI*1320*t)+0.5*sin(2*PI*1980*t)+0.25*sin(2*PI*2640*t))*exp(-t*6)':d=0.7:s=${R}`, af: 'volume=0.55'},
  impact: {d: 0.9, src: `aevalsrc='(sin(2*PI*(70-40*t)*t)*exp(-t*5)*1.2)+random(0)*exp(-t*40)*0.5':d=0.9:s=${R}`, af: 'lowpass=f=900,volume=1.0'},
  riser: {d: 1.8, src: `aevalsrc='sin(2*PI*(200+900*t/1.8)*t)*(t/1.8)*0.5+random(0)*(t/1.8)*0.2':d=1.8:s=${R}`, af: 'afade=t=out:st=1.65:d=0.15,volume=0.8'},
  swipe: {d: 0.3, src: `anoisesrc=d=0.3:c=pink:r=${R}:a=0.8`, af: 'bandpass=f=1800:width_type=h:w=2000,afade=t=in:d=0.1,afade=t=out:st=0.1:d=0.2,volume=1.2'},
}

for (const [id, {src, af}] of Object.entries(specs)) {
  await run(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', src, '-af', `${af},aformat=sample_rates=${R}:channel_layouts=mono`, '-ar', String(R), '-ac', '1', path.join(out, `${id}.wav`)])
  console.log('ok', id)
}

// Bases musicais: acordes sustentados + pulso suave (30 s, repetíveis). Gerados do zero.
const chord = (freqs, bpm, pulse) => {
  const tones = freqs.map(f => `0.18*sin(2*PI*${f}*t)+0.06*sin(2*PI*${f * 2.005}*t)`).join('+')
  const beat = pulse ? `*(0.75+0.25*pow(sin(PI*t*${bpm / 60}),2))` : ''
  return `aevalsrc='(${tones})${beat}':d=30:s=${R}`
}
const beds = {
  'bed-calm': chord([220, 277.18, 329.63, 440], 70, false),
  'bed-pulse': chord([196, 246.94, 293.66, 392], 110, true),
  'bed-cinema': chord([110, 164.81, 220, 329.63], 60, false),
}
for (const [id, src] of Object.entries(beds)) {
  await run(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', src, '-af', `lowpass=f=3200,afade=t=in:d=1.5,afade=t=out:st=28.5:d=1.5,aformat=channel_layouts=stereo,volume=0.9`, '-ar', String(R), path.join(out, `music-${id}.wav`)])
  console.log('ok music', id)
}
