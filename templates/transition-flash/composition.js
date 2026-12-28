function render({ctx, t, duration, width, height, params, ease, clamp}) {
  const k = clamp(t / duration)
  const pulse = Math.pow(Math.sin(Math.PI * k), 2)
  ctx.globalAlpha = (params.strength || 0.85) * pulse
  ctx.fillStyle = params.color || '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.globalAlpha = 1
}
