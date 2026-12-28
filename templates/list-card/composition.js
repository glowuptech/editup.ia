function render({ctx, t, duration, width, height, params, ease, clamp}) {
  const items = (Array.isArray(params.items) ? params.items : []).slice(0, 6)
  if (!items.length) return
  const intro = ease.out(clamp(t / 0.45))
  const outro = ease.in(clamp((t - (duration - 0.4)) / 0.4))
  const cardW = Math.min(width * 0.84, height * 0.9)
  const rowH = height * 0.062
  const headH = params.title ? height * 0.07 : 0
  const cardH = headH + items.length * rowH + height * 0.04
  const x = (width - cardW) / 2 + (1 - intro) * -width * 0.1
  const y = height * (params.y || 0.3)
  ctx.globalAlpha = (1 - outro) * clamp(t / 0.12)
  ctx.fillStyle = params.panel || 'rgba(12,12,18,0.86)'
  const r = height * 0.018
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + cardW, y, x + cardW, y + cardH, r)
  ctx.arcTo(x + cardW, y + cardH, x, y + cardH, r)
  ctx.arcTo(x, y + cardH, x, y, r)
  ctx.arcTo(x, y, x + cardW, y, r)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = params.accent || '#ffd23f'
  ctx.fillRect(x, y, cardW * 0.012, cardH)
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  if (params.title) {
    ctx.fillStyle = params.accent || '#ffd23f'
    ctx.font = '800 ' + Math.round(headH * 0.5) + 'px Montserrat, Inter, sans-serif'
    ctx.fillText(String(params.title), x + cardW * 0.06, y + headH * 0.62)
  }
  items.forEach((item, i) => {
    const k = ease.out(clamp((t - 0.2 - i * 0.28) / 0.35))
    const ry = y + headH + height * 0.02 + i * rowH + rowH / 2
    ctx.globalAlpha = (1 - outro) * k
    ctx.fillStyle = params.accent || '#ffd23f'
    ctx.beginPath()
    ctx.arc(x + cardW * 0.08, ry, rowH * 0.2 * k, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = params.text || '#ffffff'
    ctx.font = '600 ' + Math.round(rowH * 0.46) + 'px Inter, sans-serif'
    ctx.fillText(String(item), x + cardW * 0.14 + (1 - k) * cardW * 0.04, ry)
  })
  ctx.globalAlpha = 1
}
