function render({ctx, t, duration, width, height, params, ease, clamp}) {
  const items = (Array.isArray(params.items) ? params.items : []).slice(0, 6)
  if (!items.length) return
  const intro = ease.out(clamp(t / 0.5))
  const outro = ease.in(clamp((t - (duration - 0.4)) / 0.4))
  const cardW = Math.min(width * 0.82, height * 1.1), cardH = height * 0.42
  const x = (width - cardW) / 2, y = height * (params.y || 0.28) + (1 - intro) * height * 0.05
  const r = cardH * 0.06
  ctx.globalAlpha = (1 - outro) * clamp(t / 0.15)
  ctx.fillStyle = params.panel || 'rgba(12,12,18,0.86)'
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + cardW, y, x + cardW, y + cardH, r)
  ctx.arcTo(x + cardW, y + cardH, x, y + cardH, r)
  ctx.arcTo(x, y + cardH, x, y, r)
  ctx.arcTo(x, y, x + cardW, y, r)
  ctx.closePath()
  ctx.fill()
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = params.text || '#ffffff'
  ctx.font = '800 ' + Math.round(cardH * 0.1) + 'px Montserrat, Inter, sans-serif'
  ctx.fillText(String(params.title || ''), x + cardW * 0.05, y + cardH * 0.12)
  const max = Math.max(...items.map(i => Number(i.value) || 0), 1)
  const rowH = (cardH * 0.72) / items.length
  items.forEach((item, i) => {
    const k = ease.out(clamp((t - 0.15 - i * 0.12) / 0.7))
    const ry = y + cardH * 0.24 + i * rowH
    const trackX = x + cardW * 0.3, trackW = cardW * 0.6
    ctx.fillStyle = params.text || '#ffffff'
    ctx.font = '600 ' + Math.round(rowH * 0.42) + 'px Inter, sans-serif'
    ctx.textAlign = 'left'
    ctx.fillText(String(item.label || ''), x + cardW * 0.05, ry + rowH * 0.45)
    ctx.fillStyle = 'rgba(255,255,255,0.1)'
    ctx.fillRect(trackX, ry + rowH * 0.2, trackW, rowH * 0.5)
    ctx.fillStyle = i === 0 ? (params.accent || '#ffd23f') : (params.secondary || '#7c6cff')
    const w = trackW * ((Number(item.value) || 0) / max) * k
    ctx.fillRect(trackX, ry + rowH * 0.2, w, rowH * 0.5)
    ctx.fillStyle = params.text || '#ffffff'
    ctx.textAlign = 'left'
    ctx.fillText(Math.round((Number(item.value) || 0) * k) + (params.suffix || ''), trackX + w + rowH * 0.2, ry + rowH * 0.45)
  })
  ctx.globalAlpha = 1
}
