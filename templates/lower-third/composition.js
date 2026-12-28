function render({ctx, t, duration, width, height, params, ease, clamp, lerp}) {
  const intro = ease.out(clamp(t / 0.6))
  const outro = ease.in(clamp((t - (duration - 0.5)) / 0.5))
  const slide = (1 - intro) + outro
  const h = height * 0.13
  const w = width * 0.42
  const x = width * 0.05 - slide * (w + width * 0.06)
  const y = height * 0.78
  ctx.globalAlpha = 1 - outro * 0.4
  ctx.fillStyle = params.panel
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = params.accent
  ctx.fillRect(x, y, width * 0.008, h)
  ctx.fillStyle = params.text
  ctx.font = '700 ' + Math.round(h * 0.38) + 'px sans-serif'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(params.name, x + width * 0.02, y + h * 0.5)
  ctx.globalAlpha = 0.75 * (1 - outro)
  ctx.font = '500 ' + Math.round(h * 0.24) + 'px sans-serif'
  ctx.fillText(params.role, x + width * 0.02, y + h * 0.82)
  ctx.globalAlpha = 1
}
