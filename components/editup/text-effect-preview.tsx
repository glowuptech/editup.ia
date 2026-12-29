'use client'

import {Player} from '@remotion/player'
import {cn} from '@/lib/utils'
import {TextEffectComposition} from './text-effect-components'

export function TextEffectPreview({templateId, params, className}: {templateId: string; params: Record<string, unknown>; className?: string}) {
  return <div className={cn('h-full w-full', className)} aria-hidden="true">
    <Player
      component={TextEffectComposition}
      inputProps={{templateId, params, durationInFrames: 96, previewScale: 2}}
      durationInFrames={96}
      compositionWidth={480}
      compositionHeight={270}
      fps={24}
      initialFrame={36}
      controls={false}
      loop
      autoPlay
      playbackRate={0.8}
      style={{width: '100%', height: '100%'}}
    />
  </div>
}
