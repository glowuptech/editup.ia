function render({ctx, t, duration, width, height, params, ease, clamp}) {
  const intro = ease.out(clamp(t / 0.7))
  const outro = clamp((t - (duration - 0.4)) / 0.4)
  ctx.globalAlpha = params.dim * (1 - outro)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)
  ctx.globalAlpha = (1 - outro)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = params.color
  const size = Math.round(height * 0.11)
  ctx.font = '800 ' + size + 'px sans-serif'
  ctx.save()
  ctx.translate(width / 2, height / 2 + (1 - intro) * height * 0.04)
  ctx.globalAlpha = intro * (1 - outro)
  ctx.fillText(params.title, 0, 0)
  ctx.restore()
  ctx.fillStyle = params.accent
  const barW = width * 0.18 * ease.inOut(clamp((t - 0.2) / 0.7))
  ctx.fillRect(width / 2 - barW / 2, height / 2 + size * 0.8, barW, Math.max(3, height * 0.006))
  ctx.globalAlpha = clamp((t - 0.5) / 0.6) * (1 - outro) * 0.85
  ctx.fillStyle = params.color
  ctx.font = '500 ' + Math.round(size * 0.38) + 'px sans-serif'
  ctx.fillText(params.subtitle, width / 2, height / 2 + size * 1.5)
  ctx.globalAlpha = 1
}
