function render({ctx, t, duration, width, height, params, ease, clamp}) {
  const words = String(params.text).split(/\s+/).filter(Boolean)
  const shown = Math.min(words.length, Math.floor((t / Math.max(0.1, duration - 0.3)) * words.length) + 1)
  const size = Math.round(height * params.size)
  ctx.font = '800 ' + size + 'px sans-serif'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const gap = size * 0.3
  const widths = words.map(w => ctx.measureText(w).width)
  const total = widths.reduce((a, b) => a + b, 0) + gap * (words.length - 1)
  let x = (width - total) / 2
  const y = height * params.y
  ctx.lineWidth = Math.max(3, size * 0.12)
  ctx.lineJoin = 'round'
  words.forEach((word, i) => {
    if (i < shown) {
      const age = clamp((t - (i / words.length) * (duration - 0.3)) / 0.25)
      const pop = i === shown - 1 ? 1 + 0.12 * (1 - ease.out(age)) : 1
      ctx.save()
      ctx.translate(x + widths[i] / 2, y)
      ctx.scale(pop, pop)
      ctx.strokeStyle = '#000000'
      ctx.strokeText(word, -widths[i] / 2, 0)
      ctx.fillStyle = i === shown - 1 ? params.highlight : params.color
      ctx.fillText(word, -widths[i] / 2, 0)
      ctx.restore()
    }
    x += widths[i] + gap
  })
}
