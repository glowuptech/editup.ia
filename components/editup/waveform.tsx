'use client'

import { memo, useMemo } from 'react'

function hash(str: string) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function rng(seed: number) {
  let s = seed || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) % 10000) / 10000
  }
}

/** Forma de onda demonstrativa (determinística) desenhada em SVG com preenchimento currentColor. */
export const Waveform = memo(function Waveform({
  seed,
  width = 120,
  barWidth = 2,
  gap = 1,
  className,
}: {
  seed: string
  width?: number
  barWidth?: number
  gap?: number
  className?: string
}) {
  const step = barWidth + gap
  const count = Math.max(8, Math.min(1200, Math.floor(width / step)))
  const bars = useMemo(() => {
    const r = rng(hash(seed))
    const out: number[] = []
    let env = 0.5
    for (let i = 0; i < count; i++) {
      if (i % 9 === 0) env = 0.25 + r() * 0.75
      out.push(Math.max(0.08, Math.min(1, env * (0.35 + r() * 0.65))))
    }
    return out
  }, [seed, count])

  const d = bars
    .map((h, i) => {
      const bh = h * 100
      return `M${i * step} ${50 - bh / 2}h${barWidth}v${bh}h-${barWidth}z`
    })
    .join('')

  return (
    <svg viewBox={`0 0 ${count * step} 100`} preserveAspectRatio="none" className={className} aria-hidden>
      <path d={d} fill="currentColor" />
    </svg>
  )
})
