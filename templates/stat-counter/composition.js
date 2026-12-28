function render({ctx, t, duration, width, height, params, ease, clamp}) {
  const intro = ease.out(clamp(t / 0.7))
  const outro = ease.in(clamp((t - (duration - 0.45)) / 0.45))
  const target = Number(params.value) || 0
  const decimals = Number(params.decimals) || 0
  const count = ease.out(clamp(t / Math.min(1.4, duration * 0.6))) * target
  const shown = decimals ? count.toFixed(decimals).replace('.', ',') : Math.round(count).toLocaleString('pt-BR')
  const alpha = (1 - outro) * clamp(t / 0.15)
  const cardW = Math.min(width * 0.7, height * 0.9), cardH = height * 0.3
  const cx = width / 2, cy = height * (params.y || 0.36)
  const slide = (1 - intro) * height * 0.06 + outro * height * 0.04
  const x = cx - cardW / 2, y = cy - cardH / 2 + slide
  ctx.globalAlpha = alpha
  const r = cardH * 0.12
  ctx.fillStyle = params.panel || 'rgba(12,12,18,0.82)'
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + cardW, y, x + cardW, y + cardH, r)
  ctx.arcTo(x + cardW, y + cardH, x, y + cardH, r)
  ctx.arcTo(x, y + cardH, x, y, r)
  ctx.arcTo(x, y, x + cardW, y, r)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = params.accent || '#ffd23f'
  ctx.fillRect(x + cardW * 0.08, y + cardH * 0.84, cardW * 0.84 * clamp(t / 1.2), Math.max(4, cardH * 0.035))
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = params.accent || '#ffd23f'
  ctx.font = '800 ' + Math.round(cardH * 0.42) + 'px Montserrat, Inter, sans-serif'
  ctx.fillText((params.prefix || '') + shown + (params.suffix || ''), cx, y + cardH * 0.4)
  ctx.fillStyle = params.text || '#ffffff'
  ctx.font = '600 ' + Math.round(cardH * 0.14) + 'px Inter, sans-serif'
  ctx.fillText(String(params.label || ''), cx, y + cardH * 0.7)
  ctx.globalAlpha = 1
}
