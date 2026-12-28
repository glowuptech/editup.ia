function render({ctx, t, duration, width, height, params, ease, clamp}) {
  const intro = ease.back(clamp(t / 0.5))
  const outro = ease.in(clamp((t - (duration - 0.4)) / 0.4))
  const text = String(params.text || 'Saiba mais')
  const size = Math.round(height * 0.04)
  ctx.font = '800 ' + size + 'px Montserrat, Inter, sans-serif'
  const w = Math.min(width * 0.86, ctx.measureText(text).width + size * 3.2)
  const h = size * 2.3
  const x = (width - w) / 2
  const y = height * (params.y || 0.82) + (1 - intro) * height * 0.08 + outro * height * 0.06
  const pulse = 1 + 0.03 * Math.sin(t * 7)
  ctx.globalAlpha = (1 - outro) * clamp(t / 0.1)
  ctx.save()
  ctx.translate(width / 2, y + h / 2)
  ctx.scale(pulse, pulse)
  ctx.fillStyle = params.accent || '#ff3b5c'
  const r = h / 2
  ctx.beginPath()
  ctx.moveTo(-w / 2 + r, -h / 2)
  ctx.arcTo(w / 2, -h / 2, w / 2, h / 2, r)
  ctx.arcTo(w / 2, h / 2, -w / 2, h / 2, r)
  ctx.arcTo(-w / 2, h / 2, -w / 2, -h / 2, r)
  ctx.arcTo(-w / 2, -h / 2, w / 2, -h / 2, r)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = params.text_color || '#ffffff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 0, 0)
  ctx.restore()
  ctx.globalAlpha = 1
}
