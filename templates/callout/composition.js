function render({ctx, t, duration, width, height, params, ease, clamp}) {
  const intro = ease.back(clamp(t / 0.4))
  const outro = ease.in(clamp((t - (duration - 0.35)) / 0.35))
  const text = String(params.text || '')
  const size = Math.round(height * 0.04)
  ctx.font = '800 ' + size + 'px Montserrat, Inter, sans-serif'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const w = Math.min(width * 0.8, ctx.measureText(text).width + size * 1.6)
  const h = size * 2
  const px = (params.x === undefined ? 0.5 : params.x) * width
  const py = (params.y === undefined ? 0.3 : params.y) * height
  const x = clamp(px - w / 2, width * 0.05, width * 0.95 - w)
  const y = py - h / 2
  const scale = 0.4 + 0.6 * intro
  ctx.globalAlpha = (1 - outro) * clamp(t / 0.12)
  ctx.save()
  ctx.translate(x + w / 2, y + h / 2)
  ctx.scale(scale, scale)
  ctx.fillStyle = params.accent || '#ffd23f'
  const r = h * 0.3
  ctx.beginPath()
  ctx.moveTo(-w / 2 + r, -h / 2)
  ctx.arcTo(w / 2, -h / 2, w / 2, h / 2, r)
  ctx.arcTo(w / 2, h / 2, -w / 2, h / 2, r)
  ctx.arcTo(-w / 2, h / 2, -w / 2, -h / 2, r)
  ctx.arcTo(-w / 2, -h / 2, w / 2, -h / 2, r)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = params.text_color || '#0b0b10'
  ctx.textAlign = 'center'
  ctx.fillText(text, 0, 0)
  ctx.restore()
  if (params.arrow !== false) {
    const ax = clamp((params.targetX === undefined ? px : params.targetX * width), width * 0.08, width * 0.92)
    const ay = (params.targetY === undefined ? py + height * 0.14 : params.targetY * height)
    const grow = ease.out(clamp((t - 0.15) / 0.35))
    const sx = x + w / 2, sy = y + h
    const ex = sx + (ax - sx) * grow, ey = sy + (ay - sy) * grow
    ctx.strokeStyle = params.accent || '#ffd23f'
    ctx.lineWidth = Math.max(4, size * 0.16)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(sx, sy)
    ctx.lineTo(ex, ey)
    ctx.stroke()
    const ang = Math.atan2(ey - sy, ex - sx)
    ctx.beginPath()
    ctx.moveTo(ex, ey)
    ctx.lineTo(ex - Math.cos(ang - 0.5) * size * 0.7, ey - Math.sin(ang - 0.5) * size * 0.7)
    ctx.moveTo(ex, ey)
    ctx.lineTo(ex - Math.cos(ang + 0.5) * size * 0.7, ey - Math.sin(ang + 0.5) * size * 0.7)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}
