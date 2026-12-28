/**
 * Parte da composição que roda tanto no navegador quanto no Node: sem imports de `node:*`.
 * O contrato: o código define `function render(frame)`; frame = {ctx, t, progress, duration, width, height, fps, params, ease, lerp, clamp}.
 * `ctx` é um CanvasRenderingContext2D. A função precisa ser pura em relação a `t` (sem Date/random/estado).
 */
export const CONTRACT = `function render({ctx, t, progress, duration, width, height, fps, params, ease, lerp, clamp}) { /* desenha o quadro em t */ }`

export const helpersSource = `
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const lerp=(a,b,k)=>a+(b-a)*k;
const ease={linear:k=>k,in:k=>k*k*k,out:k=>1-Math.pow(1-k,3),inOut:k=>k<.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2,back:k=>{const c=1.70158;return 1+(c+1)*Math.pow(k-1,3)+c*Math.pow(k-1,2)},elastic:k=>k===0||k===1?k:Math.pow(2,-10*k)*Math.sin((k*10-.75)*(2*Math.PI/3))+1};
`

export function prepare(code) {
  return String(code).replace(/export\s+default\s+function\s+render/, 'function render').replace(/export\s+default\s+/, 'const __render = ')
}
