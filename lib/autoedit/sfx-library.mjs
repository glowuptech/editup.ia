// Catálogos de áudio desativados até que os novos efeitos sejam cadastrados.
export const SOUNDS = []

export const MUSIC = []

export const soundById = id => SOUNDS.find(s => s.id === id)
export const musicById = id => MUSIC.find(s => s.id === id)
export const soundPath = id => `public/sfx/${id}.wav`
export const musicPath = id => `public/sfx/music-${id}.wav`
export const soundUrl = id => `/sfx/${id}.wav`
export const musicUrl = id => `/sfx/music-${id}.wav`
export const musicFor = styleId => MUSIC.find(m => m.mood.includes(styleId))?.id ?? null
