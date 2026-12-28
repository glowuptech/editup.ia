function render({ctx, progress, width, height, params}) {
  const h = Math.max(3, height * params.thickness)
  const y = params.bottom ? height - h : 0
  ctx.globalAlpha = 0.2
  ctx.fillStyle = params.track
  ctx.fillRect(0, y, width, h)
  ctx.globalAlpha = 1
  ctx.fillStyle = params.color
  ctx.fillRect(0, y, width * progress, h)
}
