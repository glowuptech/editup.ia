function render({ctx, t, duration, width, height, params, ease, clamp}) {
  const intro = ease.out(clamp(t / 0.5))
  const outro = ease.in(clamp((t - (duration - 0.35)) / 0.35))
  const cx = (params.x === undefined ? 0.5 : params.x) * width
  const cy = (params.y === undefined ? 0.45 : params.y) * height
  const radius = Math.min(width, height) * (params.radius || 0.16)
  ctx.globalAlpha = 1 - outro
  ctx.lineCap = 'round'
  ctx.strokeStyle = params.accent || '#ffd23f'
  ctx.lineWidth = Math.max(5, radius * 0.08)
  ctx.beginPath()
  ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * intro)
  ctx.stroke()
  const pulse = (t * 1.4) % 1
  ctx.globalAlpha = (1 - pulse) * 0.5 * (1 - outro)
  ctx.lineWidth = Math.max(3, radius * 0.04)
  ctx.beginPath()
  ctx.arc(cx, cy, radius * (1 + pulse * 0.35), 0, Math.PI * 2)
  ctx.stroke()
  if (params.label) {
    ctx.globalAlpha = (1 - outro) * ease.out(clamp((t - 0.25) / 0.3))
    const size = Math.round(height * 0.032)
    ctx.font = '800 ' + size + 'px Montserrat, Inter, sans-serif'
    const w = ctx.measureText(String(params.label)).width + size * 1.2
    ctx.fillStyle = params.accent || '#ffd23f'
    ctx.fillRect(cx - w / 2, cy + radius + size * 0.6, w, size * 1.7)
    ctx.fillStyle = '#0b0b10'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(params.label), cx, cy + radius + size * 1.45)
  }
  ctx.globalAlpha = 1
}
