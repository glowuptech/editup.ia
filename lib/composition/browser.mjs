import {helpersSource, prepare} from './shared.mjs'
import {sha256} from '@noble/hashes/sha256'
import {bytesToHex} from '@noble/hashes/utils'
import {APPROVED_TEMPLATE_PINS} from '../ai-first/motion/approved-template-pins.mjs'

const BLOCKED = ['window', 'document', 'fetch', 'XMLHttpRequest', 'WebSocket', 'localStorage', 'sessionStorage', 'indexedDB', 'navigator', 'location', 'parent', 'top', 'self', 'globalThis', 'eval', 'Function', 'importScripts', 'Worker', 'setTimeout', 'setInterval', 'requestAnimationFrame']
const cache = new Map()
const approved = new Set(Object.values(APPROVED_TEMPLATE_PINS))

/**
 * Only reviewed, pinned Canvas templates may execute. Browser global shadowing
 * is defense in depth, NOT an isolation/security boundary for arbitrary JS.
 */
export function compileForBrowser(code) {
  if (typeof code !== 'string' || code.length > 60_000) return {error: 'Código de composição inválido.'}
  if (cache.has(code)) return cache.get(code)
  const digest = bytesToHex(sha256(new TextEncoder().encode(code.replace(/\r\n/g, '\n'))))
  if (!approved.has(digest)) return {error: 'Composição Canvas fora do catálogo aprovado.'}
  // A strict function cannot have an 'eval' formal parameter. Preserve all
  // shadows in the outer non-strict function, then execute approved code in
  // an inner strict closure. No generated or imported scripts are admitted.
  const body = `return (function() {"use strict";\n${helpersSource}\n${prepare(code)}\nreturn {render: typeof render==='function'?render:(typeof __render==='function'?__render:null), clamp, lerp, ease};})();`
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
  const frozen = Object.freeze({...entry, ...(entry.helpers ? {helpers:Object.freeze(entry.helpers)} : {})})
  cache.set(code, frozen)
  return frozen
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
