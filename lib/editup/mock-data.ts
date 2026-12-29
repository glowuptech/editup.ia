import {
  type Clip,
  type LibraryItem,
  type Marker,
  type Track,
  makeProps,
} from './types'
import {TEXT_EFFECTS} from './text-effects.mjs'

export const IMG = {
  studio: '/media/studio.png',
  city: '/media/city.png',
  product: '/media/product.png',
  mountain: '/media/mountain.png',
  desk: '/media/desk.png',
}

export const INITIAL_TRACKS: Track[] = [
  { id: 'fx1', name: 'Efeitos', short: 'FX', kind: 'effect', locked: false, hidden: false, muted: false, solo: false },
  { id: 'm1', name: 'Motion', short: 'M1', kind: 'motion', locked: false, hidden: false, muted: false, solo: false },
  { id: 's1', name: 'Legendas', short: 'S1', kind: 'subtitle', locked: false, hidden: false, muted: false, solo: false },
  { id: 'v2', name: 'Vídeo 2', short: 'V2', kind: 'video', locked: false, hidden: false, muted: false, solo: false },
  { id: 'v1', name: 'Vídeo 1', short: 'V1', kind: 'video', locked: false, hidden: false, muted: false, solo: false },
  { id: 'a1', name: 'Voz', short: 'A1', kind: 'audio', locked: false, hidden: false, muted: false, solo: false },
  { id: 'a2', name: 'Trilha', short: 'A2', kind: 'audio', locked: false, hidden: false, muted: false, solo: false },
]

function clip(c: Partial<Clip> & Pick<Clip, 'id' | 'trackId' | 'name' | 'kind' | 'start' | 'duration'>): Clip {
  return { offset: 0, keyframes: [], props: makeProps(), ...c }
}

const SUBS: [string, number, number][] = [
  ['Hoje eu vou te mostrar como editar mais rápido', 0.6, 3.4],
  ['usando inteligência artificial', 3.5, 5.8],
  ['sem perder o controle criativo', 5.9, 8.8],
  ['Primeiro, importe o material bruto', 9.2, 12.4],
  ['A IA encontra os melhores trechos', 13.2, 16.6],
  ['e monta uma primeira versão pra você', 16.8, 20.2],
]

export const INITIAL_CLIPS: Clip[] = [
  clip({ id: 'c_v1a', trackId: 'v1', name: 'entrevista_camA.mp4', kind: 'video', start: 0, duration: 12, thumb: IMG.studio }),
  clip({ id: 'c_v1b', trackId: 'v1', name: 'mesa_edicao.mp4', kind: 'video', start: 12, duration: 8, thumb: IMG.desk, transitionIn: 'Dissolver' }),
  clip({ id: 'c_v1c', trackId: 'v1', name: 'entrevista_camA.mp4', kind: 'video', start: 20, duration: 18, offset: 14, thumb: IMG.studio, transitionIn: 'Corte suave' }),
  clip({ id: 'c_v1d', trackId: 'v1', name: 'produto_headphone.mp4', kind: 'video', start: 38, duration: 12, thumb: IMG.product, transitionIn: 'Deslizar' }),
  clip({ id: 'c_v2a', trackId: 'v2', name: 'broll_cidade.mp4', kind: 'video', start: 6, duration: 4.5, thumb: IMG.city, props: makeProps({ scale: 100 }) }),
  clip({ id: 'c_v2b', trackId: 'v2', name: 'broll_montanha.mp4', kind: 'video', start: 26, duration: 5, thumb: IMG.mountain }),
  ...SUBS.map(([text, s, e], i) =>
    clip({
      id: `c_s${i}`,
      trackId: 's1',
      name: text,
      kind: 'subtitle',
      start: s,
      duration: +(e - s).toFixed(2),
      text,
      props: makeProps({ fontSize: 54, fontWeight: 800, stroke: 3, y: 34 }),
    }),
  ),
  clip({ id: 'c_m1', trackId: 'm1', name: 'Lower third · Marina Costa', kind: 'motion', start: 1, duration: 5, text: 'Marina Costa\nCriadora de conteúdo', props: makeProps({ fontSize: 44, y: -30, x: -18, align: 'left', animIn: 'Deslizar da esquerda', animOut: 'Fade', easing: 'ease-out' }) }),
  clip({ id: 'c_m2', trackId: 'm1', name: 'Título · Passo 1', kind: 'motion', start: 12.5, duration: 4, text: 'PASSO 01', props: makeProps({ fontSize: 96, animIn: 'Zoom', animOut: 'Fade', easing: 'ease-in-out' }) }),
  clip({ id: 'c_m3', trackId: 'm1', name: 'Chamada · Siga o canal', kind: 'motion', start: 44, duration: 5, text: 'Siga para mais dicas', props: makeProps({ fontSize: 58, y: 28, animIn: 'Subir', animOut: 'Fade' }) }),
  clip({ id: 'c_f1', trackId: 'fx1', name: 'LUT · Cinema Lavanda', kind: 'effect', start: 0, duration: 38, props: makeProps({ intensity: 70 }) }),
  clip({ id: 'c_f2', trackId: 'fx1', name: 'Zoom suave', kind: 'effect', start: 20, duration: 4, props: makeProps({ intensity: 40 }), keyframes: [] }),
  clip({ id: 'c_a1', trackId: 'a1', name: 'entrevista_voz.wav', kind: 'audio', start: 0, duration: 38 }),
  clip({ id: 'c_a1b', trackId: 'a1', name: 'narracao_cta.wav', kind: 'audio', start: 38, duration: 12, props: makeProps({ volume: 2 }) }),
  clip({ id: 'c_a2', trackId: 'a2', name: 'lofi_ambient.mp3', kind: 'audio', start: 0, duration: 50, props: makeProps({ volume: -14, fadeIn: 1.5, fadeOut: 3 }) }),
]

export const INITIAL_MARKERS: Marker[] = [
  { id: 'mk1', t: 9, label: 'Introdução', kind: 'marker' },
  { id: 'mk2', t: 20, label: 'Ponto-chave', kind: 'marker' },
  { id: 'mk3', t: 38, label: 'Call to action', kind: 'marker' },
]

/* ---------------- Biblioteca ---------------- */

const lv = (id: string, name: string, dur: number, thumb: string, parent: string | null, size: string, extra: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  name,
  kind: 'video',
  duration: dur,
  thumb,
  parent,
  size,
  ...extra,
})

export const LOCAL_ITEMS: LibraryItem[] = [
  { id: 'f_entrevistas', name: 'Entrevistas', kind: 'folder', parent: null, meta: '6 itens' },
  { id: 'f_broll', name: 'B-roll', kind: 'folder', parent: null, meta: '8 itens' },
  { id: 'f_produto', name: 'Produto', kind: 'folder', parent: null, meta: '4 itens' },
  { id: 'f_audio', name: 'Áudios', kind: 'folder', parent: null, meta: '5 itens' },
  lv('l1', 'entrevista_camA.mp4', 252, IMG.studio, null, '1,2 GB'),
  lv('l2', 'mesa_edicao.mp4', 48, IMG.desk, null, '312 MB'),
  lv('l3', 'produto_headphone.mp4', 36, IMG.product, null, '208 MB'),
  { id: 'l4', name: 'capa_episodio.png', kind: 'image', thumb: IMG.mountain, parent: null, size: '4,1 MB' },
  lv('l5', 'entrevista_camB.mp4', 252, IMG.studio, 'f_entrevistas', '1,1 GB'),
  lv('l6', 'entrevista_camA_take2.mp4', 198, IMG.studio, 'f_entrevistas', '940 MB'),
  lv('l7', 'bastidores.mp4', 74, IMG.desk, 'f_entrevistas', '402 MB'),
  lv('l8', 'broll_cidade.mp4', 18, IMG.city, 'f_broll', '96 MB'),
  lv('l9', 'broll_montanha.mp4', 22, IMG.mountain, 'f_broll', '131 MB'),
  lv('l10', 'broll_noite.mp4', 14, IMG.city, 'f_broll', '78 MB'),
  lv('l11', 'broll_cafe.mp4', 11, IMG.desk, 'f_broll', '64 MB'),
  lv('l12', 'headphone_giro.mp4', 9, IMG.product, 'f_produto', '55 MB'),
  lv('l13', 'headphone_detalhe.mp4', 12, IMG.product, 'f_produto', '71 MB'),
  { id: 'l14', name: 'entrevista_voz.wav', kind: 'audio', duration: 252, parent: 'f_audio', size: '44 MB' },
  { id: 'l15', name: 'lofi_ambient.mp3', kind: 'audio', duration: 184, parent: 'f_audio', size: '7 MB' },
  { id: 'l16', name: 'impacto_whoosh.wav', kind: 'audio', duration: 2, parent: 'f_audio', size: '0,4 MB' },
]

export const DROPBOX_ITEMS: LibraryItem[] = [
  { id: 'd_clientes', name: 'Clientes', kind: 'folder', parent: null, sync: 'synced', meta: '3 pastas' },
  { id: 'd_aurora', name: 'Aurora Café', kind: 'folder', parent: 'd_clientes', sync: 'synced', meta: '5 itens' },
  { id: 'd_nova', name: 'Nova Fitness', kind: 'folder', parent: 'd_clientes', sync: 'syncing', meta: '3 itens' },
  { id: 'd_brutos', name: 'Brutos 2026', kind: 'folder', parent: null, sync: 'cloud', meta: '12 itens' },
  lv('x1', 'aurora_spot_30s.mp4', 30, IMG.desk, 'd_aurora', '188 MB', { sync: 'synced' }),
  lv('x2', 'aurora_making_of.mp4', 142, IMG.studio, 'd_aurora', '820 MB', { sync: 'synced' }),
  lv('x3', 'aurora_cafe_close.mp4', 8, IMG.desk, 'd_aurora', '48 MB', { sync: 'cloud' }),
  lv('x4', 'nova_treino_A.mp4', 64, IMG.mountain, 'd_nova', '350 MB', { sync: 'syncing' }),
  lv('x5', 'nova_treino_B.mp4', 58, IMG.city, 'd_nova', '320 MB', { sync: 'error' }),
  lv('x6', 'cliente_briefing.mp4', 320, IMG.studio, null, '1,6 GB', { sync: 'cloud' }),
  { id: 'x7', name: 'logo_aurora.png', kind: 'image', thumb: IMG.product, parent: null, size: '1,2 MB', sync: 'synced' },
  lv('x8', 'bruto_001.mp4', 412, IMG.mountain, 'd_brutos', '2,3 GB', { sync: 'cloud' }),
  lv('x9', 'bruto_002.mp4', 388, IMG.city, 'd_brutos', '2,1 GB', { sync: 'cloud' }),
]

export const MOTION_ITEMS: LibraryItem[] = [
  { id: 'mo1', name: 'Lower third minimal', kind: 'motion', duration: 5, icon: 'PanelBottom', sample: 'Nome Sobrenome' },
  { id: 'mo2', name: 'Título cinético', kind: 'motion', duration: 4, icon: 'Type', sample: 'TÍTULO' },
  { id: 'mo3', name: 'Contador animado', kind: 'motion', duration: 3, icon: 'Hash', sample: '1.250' },
  { id: 'mo4', name: 'Barra de progresso', kind: 'motion', duration: 6, icon: 'Loader', sample: '72%' },
  { id: 'mo5', name: 'Ícone pulsante', kind: 'motion', duration: 2, icon: 'Heart', sample: '' },
  { id: 'mo6', name: 'Botão de inscrição', kind: 'motion', duration: 4, icon: 'Bell', sample: 'Inscreva-se' },
  { id: 'mo7', name: 'Gráfico de barras', kind: 'motion', duration: 5, icon: 'BarChart3', sample: '' },
  { id: 'mo8', name: 'Callout seta', kind: 'motion', duration: 3, icon: 'MoveUpRight', sample: '' },
]

export const TEXT_ITEMS: LibraryItem[] = [
  { id: 't1', name: 'Título grande', kind: 'text', duration: 4, sample: 'Título', meta: 'Geist 800' },
  { id: 't2', name: 'Legenda destaque', kind: 'text', duration: 3, sample: 'LEGENDA', meta: 'Contorno 3px' },
  { id: 't3', name: 'Legenda karaokê', kind: 'text', duration: 3, sample: 'palavra por palavra', meta: 'Realce animado' },
  { id: 't4', name: 'Assinatura', kind: 'text', duration: 5, sample: 'Marina Costa', meta: 'Lower third' },
  { id: 't5', name: 'Citação', kind: 'text', duration: 6, sample: '“Uma boa edição é invisível.”', meta: 'Serifada' },
  { id: 't6', name: 'Rótulo de produto', kind: 'text', duration: 4, sample: 'R$ 299', meta: 'Preço' },
  ...TEXT_EFFECTS.map((effect) => ({
    id: `text-${effect.id.toLowerCase()}`,
    name: `${effect.id} · ${effect.name}`,
    kind: 'text' as const,
    duration: effect.duration,
    sample: effect.previewText,
    meta: 'Template Remotion seguro',
    textEffectId: effect.id,
    params: {...effect.defaultParams},
  })),
]

export const AUDIO_ITEMS: LibraryItem[] = [
  { id: 'au1', name: 'Lo-fi ambient', kind: 'audio', duration: 184, meta: 'Trilha · 72 BPM' },
  { id: 'au2', name: 'Corporate uplift', kind: 'audio', duration: 142, meta: 'Trilha · 118 BPM' },
  { id: 'au3', name: 'Whoosh rápido', kind: 'audio', duration: 2, meta: 'SFX' },
  { id: 'au4', name: 'Impacto grave', kind: 'audio', duration: 3, meta: 'SFX' },
  { id: 'au5', name: 'Clique de interface', kind: 'audio', duration: 1, meta: 'SFX' },
  { id: 'au6', name: 'Aplausos', kind: 'audio', duration: 6, meta: 'Ambiente' },
  { id: 'au7', name: 'Pulso cinematográfico', kind: 'audio', duration: 96, meta: 'Trilha · 90 BPM' },
]

export const EFFECT_ITEMS: LibraryItem[] = [
  { id: 'ef1', name: 'LUT Cinema Lavanda', kind: 'effect', duration: 10, icon: 'Palette', meta: 'Cor' },
  { id: 'ef2', name: 'Zoom suave', kind: 'effect', duration: 3, icon: 'ZoomIn', meta: 'Movimento' },
  { id: 'ef3', name: 'Desfoque de fundo', kind: 'effect', duration: 5, icon: 'Droplets', meta: 'Desfoque' },
  { id: 'ef4', name: 'Granulação 16mm', kind: 'effect', duration: 10, icon: 'Grip', meta: 'Textura' },
  { id: 'ef5', name: 'Vinheta', kind: 'effect', duration: 10, icon: 'Circle', meta: 'Luz' },
  { id: 'ef6', name: 'Estabilizar', kind: 'effect', duration: 8, icon: 'Crosshair', meta: 'Correção' },
  { id: 'ef7', name: 'Glitch RGB', kind: 'effect', duration: 1, icon: 'Zap', meta: 'Estilo' },
  { id: 'ef8', name: 'Tremor de câmera', kind: 'effect', duration: 2, icon: 'Vibrate', meta: 'Movimento' },
]

export const TRANSITION_ITEMS: LibraryItem[] = [
  { id: 'tr1', name: 'Dissolver', kind: 'transition', duration: 0.8, icon: 'Blend' },
  { id: 'tr2', name: 'Corte suave', kind: 'transition', duration: 0.4, icon: 'Scissors' },
  { id: 'tr3', name: 'Deslizar', kind: 'transition', duration: 0.6, icon: 'ArrowRightFromLine' },
  { id: 'tr4', name: 'Zoom', kind: 'transition', duration: 0.6, icon: 'ZoomIn' },
  { id: 'tr5', name: 'Fade para preto', kind: 'transition', duration: 1, icon: 'Moon' },
  { id: 'tr6', name: 'Wipe radial', kind: 'transition', duration: 0.8, icon: 'Disc' },
  { id: 'tr7', name: 'Whip pan', kind: 'transition', duration: 0.5, icon: 'MoveHorizontal' },
  { id: 'tr8', name: 'Glitch', kind: 'transition', duration: 0.5, icon: 'Zap' },
]

export const REFERENCE_ITEMS: LibraryItem[] = [
  { id: 'rf1', name: 'Ritmo — Ali Abdaal', kind: 'reference', thumb: IMG.studio, meta: 'Cortes a cada 2,4 s', duration: 612 },
  { id: 'rf2', name: 'Paleta — Aurora Café', kind: 'reference', thumb: IMG.desk, meta: 'Quente, grão suave' },
  { id: 'rf3', name: 'Tipografia — campanha', kind: 'reference', thumb: IMG.product, meta: 'Sans geométrica' },
  { id: 'rf4', name: 'Montagem cinemática', kind: 'reference', thumb: IMG.mountain, meta: 'Planos longos', duration: 96 },
  { id: 'rf5', name: 'Ritmo — Reels de produto', kind: 'reference', thumb: IMG.city, meta: 'Cortes a cada 0,9 s', duration: 28 },
]

export const TEMPLATE_ITEMS: LibraryItem[] = [
  { id: 'tp1', name: 'Entrevista dinâmica', kind: 'template', thumb: IMG.studio, aspect: '16:9', duration: 60, meta: 'Legendas + lower third' },
  { id: 'tp2', name: 'Reels de produto', kind: 'template', thumb: IMG.product, aspect: '9:16', duration: 15, meta: 'Cortes rápidos' },
  { id: 'tp3', name: 'Depoimento cliente', kind: 'template', thumb: IMG.desk, aspect: '1:1', duration: 30, meta: 'Prova social' },
  { id: 'tp4', name: 'Vlog cinemático', kind: 'template', thumb: IMG.mountain, aspect: '21:9', duration: 90, meta: 'Letterbox + LUT' },
  { id: 'tp5', name: 'Anúncio retrato', kind: 'template', thumb: IMG.city, aspect: '4:5', duration: 20, meta: 'CTA final' },
  { id: 'tp6', name: 'Tutorial passo a passo', kind: 'template', thumb: IMG.desk, aspect: '16:9', duration: 120, meta: 'Capítulos numerados' },
]

export const RECENT_PROJECTS = [
  { id: 'p1', name: 'Episódio 42 — IA na edição', ratio: '16:9', updated: 'agora', thumb: IMG.studio, duration: '00:50' },
  { id: 'p2', name: 'Reels Aurora Café — Spot', ratio: '9:16', updated: 'há 2 h', thumb: IMG.desk, duration: '00:30' },
  { id: 'p3', name: 'Nova Fitness — Treino A', ratio: '4:5', updated: 'ontem', thumb: IMG.mountain, duration: '01:04' },
  { id: 'p4', name: 'Lançamento Headphone X', ratio: '16:9', updated: 'há 3 dias', thumb: IMG.product, duration: '00:45' },
  { id: 'p5', name: 'Vlog Cidade Noturna', ratio: '21:9', updated: 'há 1 semana', thumb: IMG.city, duration: '02:12' },
]

export const CHAT_HISTORY = [
  { id: 'h1', title: 'Montagem inicial do episódio 42', when: 'Hoje' },
  { id: 'h2', title: 'Legendas em estilo karaokê', when: 'Hoje' },
  { id: 'h3', title: 'Remover silêncios da entrevista', when: 'Ontem' },
  { id: 'h4', title: 'Aplicar identidade Aurora Café', when: 'Ontem' },
  { id: 'h5', title: 'B-roll para o trecho do produto', when: 'Esta semana' },
]
