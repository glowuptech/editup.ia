// Biblioteca de efeitos sonoros e trilhas. Todos os arquivos são sintetizados por scripts/generate-sfx.mjs (FFmpeg),
// portanto são originais do projeto, sem restrição de licença. Use para tocar na timeline e na renderização.
export const SOUNDS = [
  {id: 'whoosh-soft', label: 'Whoosh suave', kind: 'whoosh', duration: 0.6, for: ['transition', 'reveal'], intensity: 1},
  {id: 'whoosh-fast', label: 'Whoosh rápido', kind: 'whoosh', duration: 0.35, for: ['transition', 'whip'], intensity: 2},
  {id: 'pop', label: 'Pop', kind: 'pop', duration: 0.18, for: ['text', 'callout', 'counter'], intensity: 1},
  {id: 'click', label: 'Clique de interface', kind: 'ui', duration: 0.1, for: ['ui', 'list'], intensity: 1},
  {id: 'ding', label: 'Ding', kind: 'ui', duration: 0.7, for: ['result', 'cta', 'percent'], intensity: 1},
  {id: 'impact', label: 'Impacto', kind: 'impact', duration: 0.9, for: ['title', 'emphasis'], intensity: 3},
  {id: 'riser', label: 'Riser', kind: 'riser', duration: 1.8, for: ['build', 'reveal'], intensity: 2},
  {id: 'swipe', label: 'Swipe', kind: 'whoosh', duration: 0.3, for: ['list', 'slide'], intensity: 1},
]

export const MUSIC = [
  {id: 'bed-calm', label: 'Base calma', mood: ['profissional', 'documental', 'educacional'], bpm: 70},
  {id: 'bed-pulse', label: 'Base pulsante', mood: ['dinamico', 'comercial', 'criativo'], bpm: 110},
  {id: 'bed-cinema', label: 'Base cinematográfica', mood: ['cinematografico'], bpm: 60},
]

export const soundById = id => SOUNDS.find(s => s.id === id)
export const musicById = id => MUSIC.find(s => s.id === id)
export const soundPath = id => `public/sfx/${id}.wav`
export const musicPath = id => `public/sfx/music-${id}.wav`
export const soundUrl = id => `/sfx/${id}.wav`
export const musicUrl = id => `/sfx/music-${id}.wav`
export const musicFor = styleId => (MUSIC.find(m => m.mood.includes(styleId)) ?? MUSIC[0]).id
