// Predefinições de estilo do AutoEdit. A IA decide o criativo; estes parâmetros limitam e calibram a execução.
export const FEATURES = [
  {id: 'cuts', label: 'Cortar silêncios e vícios', default: true},
  {id: 'retakes', label: 'Escolher o melhor take', default: true},
  {id: 'captions', label: 'Legendas animadas', default: false, available: false},
  {id: 'graphics', label: 'Motion graphics contextuais', default: false, available: false},
  {id: 'transitions', label: 'Transições', default: false, available: false},
  {id: 'sfx', label: 'Efeitos sonoros', default: false, available: false},
  {id: 'music', label: 'Trilha de fundo com ducking', default: false, available: false},
  {id: 'audio', label: 'Normalizar e limpar áudio', default: true},
  {id: 'color', label: 'Ajustar exposição e temperatura dos takes', default: true},
  {id: 'reframe', label: 'Reenquadramento e zooms', default: true},
]

const base = {
  silenceMin: 0.45, // pausa mínima (s) que vira corte
  keepPause: 0.14, // pausa natural preservada em cada lado do corte
  fillers: true,
  punchIn: false, punchScale: 1.08, punchEvery: 2,
  captionStyle: 'clean-bar', captionMaxWords: 5, captionPosition: 'lower',
  graphicsPer60: 4, sfxPer60: 4, transition: 'cut', transitionDuration: 0.25,
  targetLufs: -16, musicDb: -22, duckDb: -14, maxDuration: null,
}

export const STYLES = {
  dinamico: {id: 'dinamico', label: 'Dinâmico', hint: 'Ritmo ágil, cortes curtos e reenquadramentos.',
    ...base, silenceMin: 0.3, keepPause: 0.08, punchIn: true, punchScale: 1.1, punchEvery: 2, captionStyle: 'karaoke-pop', captionMaxWords: 3,
    graphicsPer60: 7, sfxPer60: 7, transition: 'whip', transitionDuration: 0.2, targetLufs: -14},
  profissional: {id: 'profissional', label: 'Profissional', hint: 'Cortes precisos e áudio limpo.',
    ...base, silenceMin: 0.6, keepPause: 0.2, captionStyle: 'clean-bar', captionMaxWords: 6, graphicsPer60: 3, sfxPer60: 1, transition: 'cut', targetLufs: -16},
  cinematografico: {id: 'cinematografico', label: 'Cinematográfico', hint: 'Planos longos e ritmo contemplativo.',
    ...base, silenceMin: 0.9, keepPause: 0.35, captionStyle: 'cinema', captionMaxWords: 7, graphicsPer60: 2, sfxPer60: 3, transition: 'dip', transitionDuration: 0.4, targetLufs: -18, musicDb: -20},
  documental: {id: 'documental', label: 'Documental', hint: 'Fala em primeiro plano e cortes discretos.',
    ...base, silenceMin: 0.75, keepPause: 0.3, captionStyle: 'documentary', captionMaxWords: 7, graphicsPer60: 3, sfxPer60: 1, transition: 'cut', targetLufs: -18},
  educacional: {id: 'educacional', label: 'Educacional', hint: 'Ritmo didático e reenquadramento discreto.',
    ...base, silenceMin: 0.5, keepPause: 0.18, captionStyle: 'highlight-box', captionMaxWords: 5, graphicsPer60: 6, sfxPer60: 2, transition: 'cut', targetLufs: -16},
  comercial: {id: 'comercial', label: 'Comercial', hint: 'Mensagem direta e ritmo ágil.',
    ...base, silenceMin: 0.35, keepPause: 0.1, punchIn: true, punchScale: 1.06, captionStyle: 'bold-yellow', captionMaxWords: 4, graphicsPer60: 6, sfxPer60: 5, transition: 'whip', transitionDuration: 0.22, targetLufs: -14},
  criativo: {id: 'criativo', label: 'Criativo', hint: 'Ritmo e cortes ousados.',
    ...base, silenceMin: 0.32, keepPause: 0.08, punchIn: true, punchScale: 1.12, punchEvery: 1, captionStyle: 'kinetic', captionMaxWords: 3, graphicsPer60: 8, sfxPer60: 8, transition: 'flash', transitionDuration: 0.18, targetLufs: -14},
  personalizado: {id: 'personalizado', label: 'Personalizado', hint: 'Parâmetros definidos por você.', ...base},
}

export const STYLE_LIST = Object.values(STYLES)

export function resolveStyle(id, overrides = {}) {
  const style = STYLES[id] ?? STYLES.dinamico
  return {...style, ...Object.fromEntries(Object.entries(overrides).filter(([key, value]) => key in base && value !== undefined && value !== null))}
}

export function defaultFeatures() {
  return Object.fromEntries(FEATURES.map(f => [f.id, f.default]))
}
