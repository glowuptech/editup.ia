function render({ctx, t, duration, width, height, params, ease, clamp}) {
  // Faixa que atravessa o quadro em torno do corte (t = duration/2): esconde a emenda sem sobrepor clipes.
  const k = clamp(t / duration)
  const reach = ease.inOut(k)
  const bandW = width * 0.55
  const x = -bandW + (width + bandW * 2) * reach
  const alpha = Math.sin(Math.PI * k)
  ctx.globalAlpha = 0.9 * alpha
  const grad = ctx.createLinearGradient(x, 0, x + bandW, 0)
  grad.addColorStop(0, 'rgba(255,255,255,0)')
  grad.addColorStop(0.5, params.color || '#ffffff')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = grad
  ctx.fillRect(x, 0, bandW, height)
  ctx.globalAlpha = 1
}
