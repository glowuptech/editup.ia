function render({ctx, t, duration, width, height, params, ease, clamp}) {
  // Mergulho parcial (nunca 100% preto) para manter continuidade e evitar tela preta acidental.
  const k = clamp(t / duration)
  ctx.globalAlpha = (params.depth || 0.55) * Math.pow(Math.sin(Math.PI * k), 1.5)
  ctx.fillStyle = params.color || '#000000'
  ctx.fillRect(0, 0, width, height)
  ctx.globalAlpha = 1
}
