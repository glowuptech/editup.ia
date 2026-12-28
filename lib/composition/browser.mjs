import {helpersSource, prepare} from './shared.mjs'

const BLOCKED = ['window', 'document', 'fetch', 'XMLHttpRequest', 'WebSocket', 'localStorage', 'sessionStorage', 'indexedDB', 'navigator', 'location', 'parent', 'top', 'self', 'globalThis', 'eval', 'Function', 'importScripts', 'Worker', 'setTimeout', 'setInterval', 'requestAnimationFrame']
const cache = new Map()

/** Compila o código de uma composição para o navegador. Globais perigosos são sombreados por `undefined`. */
export function compileForBrowser(code) {
  if (cache.has(code)) return cache.get(code)
  const body = `"use strict";\n${helpersSource}\n${prepare(code)}\nreturn {render: typeof render==='function'?render:(typeof __render==='function'?__render:null), clamp, lerp, ease}`
  let entry
  try {
    // eslint-disable-next-line no-new-func
    const factory = new Function(...BLOCKED, body)
    const made = factory(...BLOCKED.map(() => undefined))
    entry = made.render ? {render: made.render, helpers: {clamp: made.clamp, lerp: made.lerp, ease: made.ease}, error: null} : {error: 'O código não define `function render(frame)`.'}
  } catch (error) {
    entry = {error: error instanceof Error ? error.message : String(error)}
  }
  if (cache.size > 60) cache.clear()
  cache.set(code, entry)
  return entry
}

/** Desenha a composição no instante local `t` (segundos desde o início do clipe). Nunca lança: devolve a mensagem de erro. */
export function drawComposition(ctx, {code, params = {}, t, duration, width, height, fps = 30}) {
  const compiled = compileForBrowser(code)
  if (compiled.error) return compiled.error
  try {
    ctx.save()
    compiled.render({ctx, t, progress: duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 0, duration, width, height, fps, params, ...compiled.helpers})
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  } finally {
    ctx.restore()
  }
}
