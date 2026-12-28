import vm from 'node:vm'
import {CONTRACT, helpersSource, prepare} from './shared.mjs'

export {CONTRACT, helpersSource, prepare}

const DRAW_CALLS = new Set(['fillRect', 'strokeRect', 'fillText', 'strokeText', 'fill', 'stroke', 'drawImage', 'clearRect'])

export function recordingContext() {
  const calls = {draws: 0, total: 0}
  const state = {}
  const target = {
    measureText: text => ({width: String(text).length * (parseFloat(state.font) || 16) * 0.55}),
    createLinearGradient: () => ({addColorStop() {}}),
    createRadialGradient: () => ({addColorStop() {}}),
    createPattern: () => ({}),
    getTransform: () => ({a: 1, b: 0, c: 0, d: 1, e: 0, f: 0}),
  }
  const ctx = new Proxy(target, {
    get(obj, key) {
      if (key in obj) return obj[key]
      if (key in state) return state[key]
      return (...args) => {
        calls.total++
        if (DRAW_CALLS.has(key) && key !== 'clearRect') {
          if (key === 'fillText' || key === 'strokeText') {
            const [text, x, y] = args
            if (typeof text !== 'string' && typeof text !== 'number') throw new TypeError(`${String(key)} exige texto.`)
            if (![x, y].every(Number.isFinite)) throw new TypeError(`${String(key)} recebeu coordenadas inválidas (${x}, ${y}).`)
          }
          if (key === 'fillRect' || key === 'strokeRect') {
            if (!args.every(Number.isFinite)) throw new TypeError(`${String(key)} recebeu valores inválidos (${args.join(', ')}).`)
          }
          calls.draws++
        }
      }
    },
    set(obj, key, value) {
      if (key === 'globalAlpha' && !(Number.isFinite(value))) throw new TypeError('globalAlpha inválido.')
      state[key] = value
      return true
    },
  })
  return {ctx, calls}
}

export function compile(code) {
  const sandbox = vm.createContext(Object.create(null), {codeGeneration: {strings: false, wasm: false}})
  const script = new vm.Script(`${helpersSource}\n${prepare(code)}\n;(typeof render==='function'?render:(typeof __render==='function'?__render:null))`, {filename: 'composition.js'})
  const render = script.runInContext(sandbox, {timeout: 800})
  if (typeof render !== 'function') throw new Error('O código precisa definir `function render(frame)`.')
  const helpers = new vm.Script(`({clamp,lerp,ease})`).runInContext(sandbox)
  return {render, helpers, sandbox}
}

export function renderAt(compiled, {t, duration, width = 1280, height = 720, fps = 30, params = {}}) {
  const {ctx, calls} = recordingContext()
  const progress = duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 0
  compiled.render({ctx, t, progress, duration, width, height, fps, params: structuredClone(params), ...compiled.helpers})
  return calls
}

export function validate({code, params = {}, duration}) {
  const report = {ok: true, errors: [], samples: [], warnings: []}
  if (typeof code !== 'string' || code.length > 60_000) return {...report, ok: false, errors: ['Código ausente ou maior que 60 KB.']}
  if (!(duration > 0 && duration <= 600)) return {...report, ok: false, errors: ['duration precisa estar entre 0 e 600 segundos.']}
  if (/\b(import|require|fetch|XMLHttpRequest|WebSocket|eval|Function|process|globalThis|window|document|Date\.now|Math\.random)\b/.test(prepare(code).replace(/\/\/.*$/gm, ''))) {
    report.warnings.push('O código usa APIs não determinísticas ou proibidas (import/require/fetch/eval/Date.now/Math.random...). Isso não funciona no sandbox e quebra a renderização por quadro.')
  }
  let compiled
  try {
    compiled = compile(code)
  } catch (error) {
    return {...report, ok: false, errors: [`Erro ao compilar: ${error.message}`]}
  }
  for (const k of [0, 0.15, 0.5, 0.85, 1]) {
    const t = duration * k
    try {
      const calls = renderAt(compiled, {t, duration, params})
      report.samples.push({t: Math.round(t * 1000) / 1000, draws: calls.draws, commands: calls.total})
    } catch (error) {
      report.errors.push(`Em t=${Math.round(t * 100) / 100}s: ${error.message}`)
    }
  }
  if (!report.errors.length && report.samples.every(sample => sample.draws === 0)) report.errors.push('A composição não desenhou nada em nenhum instante testado (resultado em branco).')
  if (!report.errors.length && new Set(report.samples.map(s => `${s.draws}:${s.commands}`)).size === 1) report.warnings.push('O desenho é idêntico em todos os instantes: não há animação ao longo do tempo.')
  report.ok = report.errors.length === 0
  return report
}
