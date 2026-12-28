function render({ctx, t, duration, width, height, params, ease, clamp}) {
  const intro = ease.out(clamp(t / 0.55))
  const outro = ease.in(clamp((t - (duration - 0.4)) / 0.4))
  const cardW = Math.min(width * 0.88, height * 1.1), cardH = height * 0.26
  const x = (width - cardW) / 2, y = height * (params.y || 0.3)
  ctx.globalAlpha = (1 - outro) * clamp(t / 0.12)
  const half = cardW / 2
  const panel = (px, color, title, value, label, k) => {
    ctx.fillStyle = color
    ctx.fillRect(px, y, half * k, cardH)
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.globalAlpha = (1 - outro) * k
    ctx.font = '700 ' + Math.round(cardH * 0.13) + 'px Inter, sans-serif'
    ctx.fillText(String(title || ''), px + half / 2, y + cardH * 0.2)
    ctx.font = '800 ' + Math.round(cardH * 0.34) + 'px Montserrat, Inter, sans-serif'
    ctx.fillText(String(value || ''), px + half / 2, y + cardH * 0.52)
    ctx.font = '500 ' + Math.round(cardH * 0.12) + 'px Inter, sans-serif'
    ctx.fillText(String(label || ''), px + half / 2, y + cardH * 0.82)
    ctx.globalAlpha = 1 - outro
  }
  panel(x, params.colorA || '#3a3f5c', params.titleA, params.valueA, params.labelA, intro)
  panel(x + half, params.colorB || '#7c6cff', params.titleB, params.valueB, params.labelB, ease.out(clamp((t - 0.15) / 0.55)))
  const badge = cardH * 0.22
  ctx.fillStyle = '#ffd23f'
  ctx.beginPath()
  ctx.arc(x + half, y + cardH / 2, badge * intro, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#0b0b10'
  ctx.font = '800 ' + Math.round(badge * 0.9) + 'px Montserrat, Inter, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('VS', x + half, y + cardH / 2)
  ctx.globalAlpha = 1
}
