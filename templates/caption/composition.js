function render({ctx, t, duration, width, height, params, ease, clamp, lerp}) {
  const words = Array.isArray(params.words) ? params.words : []
  if (!words.length) return
  const style = params.style || 'karaoke-pop'
  const family = params.fontFamily || 'Montserrat'
  const accent = params.accent || '#ffd23f'
  const color = params.color || '#ffffff'
  const emphasis = Array.isArray(params.emphasis) ? params.emphasis : []
  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9%$]/g, '')
  const upper = style === 'bold-yellow' || style === 'kinetic'
  const base = Math.round(height * (params.size || (width < height ? 0.04 : 0.056)))
  const marginX = width * 0.07
  const maxWidth = width - marginX * 2
  const weight = style === 'cinema' || style === 'documentary' ? 600 : 800
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.lineJoin = 'round'
  const font = size => weight + ' ' + Math.round(size) + 'px ' + family + ', Inter, sans-serif'
  const labels = words.map(w => (upper ? String(w.w).toUpperCase() : String(w.w)))
  const isKey = words.map(w => emphasis.indexOf(norm(w.w)) >= 0 || /\d/.test(w.w))
  let size = base
  const measure = () => {
    ctx.font = font(size)
    return labels.map((l, i) => ctx.measureText(l).width * (isKey[i] && style !== 'cinema' ? 1.08 : 1))
  }
  let widths = measure()
  const gap = () => size * (style === 'cinema' ? 0.42 : 0.28)
  const total = () => widths.reduce((a, b) => a + b, 0) + gap() * (labels.length - 1)
  let lines = [[...labels.keys()]]
  if (total() > maxWidth) {
    const half = Math.ceil(labels.length / 2)
    lines = [[...labels.keys()].slice(0, half), [...labels.keys()].slice(half)]
    while (Math.max(...lines.map(l => l.reduce((s, i) => s + widths[i], 0) + gap() * (l.length - 1))) > maxWidth && size > base * 0.6) {
      size *= 0.92
      widths = measure()
    }
  }
  const lineHeight = size * 1.28
  const anchor = params.position === 'upper' ? 0.2 : params.position === 'center' ? 0.5 : (params.y || (width < height ? 0.7 : 0.82))
  const blockH = lines.length * lineHeight
  const top = clamp(height * anchor - blockH / 2, height * 0.06, height * 0.94 - blockH)
  const left = style === 'documentary' ? marginX : null
  const enter = ease.out(clamp(t / 0.14))
  const exit = clamp((t - (duration - 0.1)) / 0.1)
  const groupAlpha = (1 - exit) * clamp(t / 0.08)
  let active = -1
  words.forEach((w, i) => { if (t >= w.s - 0.02) active = i })
  const rr = (x, y, w, h, r) => {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }
  ctx.globalAlpha = groupAlpha
  if (style === 'clean-bar') {
    const widest = Math.max(...lines.map(l => l.reduce((s, i) => s + widths[i], 0) + gap() * (l.length - 1)))
    const padX = size * 0.7, padY = size * 0.34
    ctx.fillStyle = 'rgba(10,10,14,0.72)'
    rr((width - widest) / 2 - padX, top - padY, widest + padX * 2, blockH + padY * 2, size * 0.34)
    ctx.fill()
  }
  lines.forEach((line, row) => {
    const lineW = line.reduce((s, i) => s + widths[i], 0) + gap() * (line.length - 1)
    let x = left === null ? (width - lineW) / 2 : left
    const y = top + row * lineHeight + lineHeight / 2
    line.forEach(i => {
      const w = words[i]
      const isActive = i === active
      const born = clamp((t - w.s) / 0.18)
      let scale = 1
      let dy = 0
      let rot = 0
      let alpha = 1
      if (style === 'karaoke-pop') scale = (0.9 + 0.1 * enter) * (isActive ? 1 + 0.16 * (1 - ease.out(born)) : 1)
      else if (style === 'kinetic') {
        const k = ease.back(clamp((t - Math.max(0, w.s - 0.05)) / 0.22))
        scale = i <= active ? 0.6 + 0.4 * k : 0.01
        dy = (1 - k) * size * 0.35
        rot = (1 - k) * (i % 2 ? 0.08 : -0.08)
        if (i > active) alpha = 0
      } else if (style === 'cinema') { alpha = enter; dy = (1 - enter) * size * 0.2 }
      else scale = 0.94 + 0.06 * enter
      const key = isKey[i]
      const cx = x + widths[i] / 2
      ctx.save()
      ctx.globalAlpha = groupAlpha * alpha
      ctx.translate(cx, y + dy)
      ctx.rotate(rot)
      ctx.scale(scale, scale)
      const fs = key && style !== 'cinema' ? size * 1.08 : size
      ctx.font = font(fs)
      const hot = style === 'highlight-box' ? false : (isActive && style !== 'cinema' && style !== 'documentary') || key
      if (style === 'highlight-box' && isActive) {
        ctx.fillStyle = accent
        rr(-widths[i] / 2 - size * 0.16, -fs * 0.62, widths[i] + size * 0.32, fs * 1.24, size * 0.22)
        ctx.fill()
      }
      const heavy = style !== 'cinema' && style !== 'documentary' && style !== 'clean-bar'
      if (heavy) {
        ctx.lineWidth = Math.max(3, size * (style === 'bold-yellow' ? 0.2 : 0.16))
        ctx.strokeStyle = style === 'highlight-box' && isActive ? 'rgba(0,0,0,0)' : '#0b0b10'
        ctx.strokeText(labels[i], -widths[i] / 2, 0)
      } else {
        ctx.shadowColor = 'rgba(0,0,0,0.65)'
        ctx.shadowBlur = size * 0.3
        ctx.shadowOffsetY = size * 0.06
      }
      ctx.fillStyle = style === 'highlight-box' && isActive ? '#0b0b10' : hot ? accent : color
      ctx.fillText(labels[i], -widths[i] / 2, 0)
      ctx.restore()
      x += widths[i] + gap()
    })
  })
  ctx.globalAlpha = 1
}
