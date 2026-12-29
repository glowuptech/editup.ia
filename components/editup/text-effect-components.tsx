'use client'

import {Fragment, type CSSProperties} from 'react'
import {AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig} from 'remotion'
import {normalizeTextEffectParams} from '@/lib/editup/text-effects.mjs'

const GRADIENT = 'linear-gradient(90deg, #B9ADFF, #FF8AC8)'
const EASE = Easing.bezier(0.16, 1, 0.3, 1)
const clamp = (value: number) => Math.max(0, Math.min(1, value))
const reveal = (frame: number, start: number, end: number) => interpolate(frame, [start, Math.max(start + 1, end)], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: EASE})

function highlightStyle(highlighted: boolean, color = '#FFFFFF'): CSSProperties {
  return highlighted
    ? {backgroundImage: GRADIENT, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', WebkitTextFillColor: 'transparent'}
    : {color}
}

function parseWordHighlights(text: string) {
  return text.split(/\s+/).filter(Boolean).map(token => ({text: token.replace(/^\*+/, '').replace(/\*+$/, ''), highlighted: token.startsWith('*')}))
}

function parseCharacterHighlights(text: string) {
  const chars: {character: string; highlighted: boolean}[] = []
  let highlighted = false
  for (const character of text) {
    if (character === '[') {highlighted = true; continue}
    if (character === ']') {highlighted = false; continue}
    chars.push({character, highlighted})
  }
  return chars
}

export function TextEffectComposition({templateId, params: inputParams, durationInFrames: suppliedDuration, previewScale = 1}: {templateId: string; params: Record<string, unknown>; durationInFrames?: number; previewScale?: number}) {
  const frame = useCurrentFrame()
  const config = useVideoConfig()
  const fps = config.fps
  const durationInFrames = Math.max(1, suppliedDuration ?? config.durationInFrames)
  const params = normalizeTextEffectParams(templateId, inputParams)
  if (!params) return null
  const size = Math.min(config.width, config.height)
  const fadeStart = Math.max(0, durationInFrames - Math.min(Math.round(fps * 0.4), Math.round(durationInFrames * 0.2)))
  const fade = 1 - reveal(frame, fadeStart, durationInFrames)
  const common = {fontFamily: 'Geist, Arial, sans-serif', textAlign: 'center' as const, textShadow: '0 2px 16px rgba(0,0,0,0.82)', opacity: fade, maxWidth: '90%', pointerEvents: 'none' as const}

  if (templateId === 'E002' && 'text' in params) {
    const words = parseWordHighlights(params.text)
    const fontSize = size * params.fontScale * previewScale
    return <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', padding: size * 0.06, pointerEvents: 'none'}}>
      <div style={{...common, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', columnGap: fontSize * 0.2, rowGap: fontSize * 0.04, fontSize, fontWeight: 700, letterSpacing: '-0.04em', lineHeight: 1.12}}>
        {words.map((word, index) => {
          const progress = reveal(frame, 8 + index * params.wordIntervalFrames, 8 + index * params.wordIntervalFrames + params.wordRevealFrames)
          return <span key={`${index}-${word.text}`} style={{...highlightStyle(word.highlighted), display: 'inline-block', opacity: progress, transform: `translateY(${(1 - progress) * size * 0.045}px) scale(${0.96 + progress * 0.04})`, filter: `blur(${(1 - progress) * 5}px)`}}>{word.text}</span>
        })}
      </div>
    </AbsoluteFill>
  }

  if (templateId === 'E003' && 'blocks' in params) {
    const blocks = params.blocks
    const blockFrames = Math.max(1, Math.floor(durationInFrames / blocks.length))
    const index = Math.min(blocks.length - 1, Math.floor(frame / blockFrames))
    const block = blocks[index]
    const localFrame = frame - index * blockFrames
    const exitStart = Math.max(0, blockFrames - Math.min(8, Math.round(fps * 0.22)))
    const exit = reveal(localFrame, exitStart, blockFrames)
    const smallIn = reveal(localFrame, 0, Math.min(8, Math.round(fps * 0.25)))
    const largeIn = reveal(localFrame, Math.min(6, blockFrames - 1), Math.min(15, blockFrames))
    const maxWordLength = Math.max(1, block.large.length)
    const fontSize = Math.min(size * params.fontScale * previewScale, config.width * previewScale * 0.84 / (maxWordLength * 0.58))
    return <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', pointerEvents: 'none'}}>
      <div style={{...common, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: size * 0.012, transform: `scale(${1 - exit * 0.06})`}}>
        <span style={{fontSize: size * 0.052 * previewScale, fontWeight: 500, color: '#E3E2EC', opacity: smallIn * (1 - exit), transform: `translateY(${(1 - smallIn) * size * 0.018}px)`}}>{block.small}</span>
        <span style={{...highlightStyle(!block.white), color: block.white ? '#FFFFFF' : undefined, fontSize, fontWeight: 800, letterSpacing: '-0.045em', lineHeight: 1.04, textTransform: 'uppercase', opacity: largeIn * (1 - exit), transform: `translateY(${(1 - largeIn) * size * 0.035}px) scale(${0.94 + largeIn * 0.06})`, overflowWrap: 'anywhere'}}>{block.large}</span>
      </div>
    </AbsoluteFill>
  }

  if (templateId === 'E007' && 'text' in params) {
    const characters = parseCharacterHighlights(params.text)
    const typed = Math.max(0, Math.min(characters.length, Math.floor((frame - 10) / params.framesPerCharacter)))
    const typing = frame >= 10 && typed < characters.length
    const cursorVisible = typing || Math.floor(frame / Math.max(1, Math.round(fps * 0.45))) % 2 === 0
    const entrance = reveal(frame, 0, Math.min(12, durationInFrames))
    const cursor = <span aria-hidden style={{display: 'inline-block', width: Math.max(2, size * 0.006 * previewScale), height: '0.94em', marginLeft: size * 0.004, verticalAlign: '-0.08em', borderRadius: 2, background: '#FF8AC8', opacity: cursorVisible ? 1 : 0}} />
    return <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', padding: size * 0.06, pointerEvents: 'none'}}>
      <div style={{...common, fontSize: size * params.fontScale * previewScale, fontWeight: 800, letterSpacing: '-0.045em', lineHeight: 1.18, opacity: entrance * fade, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>
        {characters.map((item, index) => <Fragment key={`${index}-${item.character}`}>
          {index === typed && cursor}
          <span style={{...highlightStyle(item.highlighted), opacity: index < typed ? 1 : 0}}>{item.character}</span>
        </Fragment>)}
        {typed >= characters.length && cursor}
      </div>
    </AbsoluteFill>
  }

  return null
}
