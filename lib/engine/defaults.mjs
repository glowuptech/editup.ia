export const DEFAULT_PROPS = {
  scale: 100, x: 0, y: 0, rotation: 0, opacity: 100,
  cropT: 0, cropR: 0, cropB: 0, cropL: 0,
  speed: 1, reverse: false,
  maskType: 'none', maskFeather: 20, maskInvert: false,
  exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0,
  volume: 0, fadeIn: 0, fadeOut: 0, denoise: false, denoiseAmount: 50,
  fontFamily: 'Geist', fontSize: 64, fontWeight: 700, color: '#ffffff', align: 'center', stroke: 0,
  animIn: 'Nenhuma', animOut: 'Nenhuma', animDuration: 0.4, easing: 'ease-out', intensity: 100, blend: 'Normal',
}

export const ASPECT_SIZES = {
  '16:9': {w: 1920, h: 1080},
  '9:16': {w: 1080, h: 1920},
  '1:1': {w: 1080, h: 1080},
  '4:5': {w: 1080, h: 1350},
  '21:9': {w: 2560, h: 1080},
  custom: {w: 1600, h: 900},
}

export const TRACK_LABELS = {
  video: ['Vídeo', 'V'],
  audio: ['Áudio', 'A'],
  subtitle: ['Legendas', 'S'],
  motion: ['Motion', 'M'],
  effect: ['Efeitos', 'FX'],
}

export function makeProps(patch = {}) {
  return {...DEFAULT_PROPS, ...patch}
}
