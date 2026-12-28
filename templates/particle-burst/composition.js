function render({ctx, t, duration, width, height, params, ease, clamp}) {
  // Partículas determinísticas (sem random): posição = função pura do índice e de t.
  const count = Math.min(80, Number(params.count) || 36)
  const cx = (params.x === undefined ? 0.5 : params.x) * width
  const cy = (params.y === undefined ? 0.5 : params.y) * height
  const spread = Math.min(width, height) * (params.spread || 0.45)
  const life = Math.min(duration, 1.4)
  const k = clamp(t / life)
  const colors = Array.isArray(params.colors) && params.colors.length ? params.colors : ['#ffd23f', '#ff3b5c', '#7c6cff', '#ffffff']
  for (let i = 0; i < count; i++) {
    const seed = Math.sin(i * 127.1 + 311.7) * 43758.5453
    const frac = seed - Math.floor(seed)
    const angle = (i / count) * Math.PI * 2 + frac * 0.6
    const dist = spread * (0.35 + 0.65 * frac) * ease.out(k)
    const fall = k * k * spread * 0.35
    const x = cx + Math.cos(angle) * dist
    const y = cy + Math.sin(angle) * dist + fall
    const size = Math.max(3, Math.min(width, height) * (0.008 + 0.012 * frac)) * (1 - k * 0.6)
    ctx.globalAlpha = Math.max(0, 1 - k) * 0.95
    ctx.fillStyle = colors[i % colors.length]
    ctx.fillRect(x - size / 2, y - size / 2, size, size)
  }
  ctx.globalAlpha = 1
}
