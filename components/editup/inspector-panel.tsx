'use client'

import {useEffect, useState} from 'react'
import { AlignCenter, AlignLeft, AlignRight, Code2, Film, MousePointerClick, Music, Shapes, SlidersHorizontal, Trash2, Type, Wand2 } from 'lucide-react'
import { useEditor, usePlayback } from '@/lib/editup/store'
import { type Clip, type ClipProps, fmtTime } from '@/lib/editup/types'
import {isTextEffectId, normalizeTextEffectParams} from '@/lib/editup/text-effects.mjs'
import { cn } from '@/lib/utils'
import { PanelHeader, Segmented, inputClass, NativeSelect, Field, IconButton } from './ui-kit'
import { CodeView } from './code-view'
import { EasingCurve, PropColor, PropRow, PropSelect, PropSlider, PropSwitch, Section } from './inspector-controls'
import {TextEffectPreview} from './text-effect-preview'

const ANIMS = ['Nenhuma', 'Fade', 'Zoom', 'Subir', 'Deslizar da esquerda', 'Digitar']
const EASINGS = [
  { value: 'linear', label: 'Linear' },
  { value: 'ease-in', label: 'Ease in' },
  { value: 'ease-out', label: 'Ease out' },
  { value: 'ease-in-out', label: 'Ease in-out' },
  { value: 'spring', label: 'Mola (spring)' },
]
const FONTS = ['Geist', 'Geist Mono', 'Georgia', 'Impact', 'Arial Black']
const KIND_LABEL = { video: 'Vídeo', audio: 'Áudio', subtitle: 'Legenda', motion: 'Motion', effect: 'Efeito' } as const
const KIND_ICON = { video: Film, audio: Music, subtitle: Type, motion: Shapes, effect: Wand2 } as const

export function InspectorPanel() {
  const ed = useEditor()
  return (
    <section aria-label="Ajustes" className="flex h-full min-w-0 flex-col bg-panel">
      <PanelHeader title="Ajustes" icon={SlidersHorizontal}>
        <Segmented
          value={ed.inspTab}
          onChange={(v) => ed.set({ inspTab: v })}
          options={[
            { value: 'props', label: 'Propriedades' },
            { value: 'code', label: 'Código', icon: Code2 },
          ]}
        />
      </PanelHeader>
      {ed.inspTab === 'code' ? <CodeView /> : <Properties />}
    </section>
  )
}

function Properties() {
  const ed = useEditor()
  const sel = ed.selectedClips
  if (sel.length === 0) return <ProjectProps />
  return <ClipProps clips={sel} />
}

function ProjectProps() {
  const ed = useEditor()
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="flex flex-col items-center gap-1.5 border-b border-border px-6 py-6 text-center">
        <MousePointerClick className="size-6 text-muted-foreground" aria-hidden />
        <p className="text-[12px] font-medium">Nenhum clipe selecionado</p>
        <p className="text-[11px] text-muted-foreground">Selecione um clipe na timeline para editar transformação, cor, áudio e animações.</p>
      </div>
      <Section title="Composição">
        <PropRow label="Resolução">
          <span className="font-mono text-[11px]">
            {ed.dims.w} × {ed.dims.h}
          </span>
        </PropRow>
        <PropRow label="Proporção">
          <span className="text-[11px]">{ed.aspect === 'custom' ? 'Personalizada' : ed.aspect}</span>
        </PropRow>
        <PropSelect label="Taxa de quadros" value={String(ed.fps)} onChange={(v) => ed.set({ fps: +v })} options={['24', '25', '30', '50', '60'].map((v) => ({ value: v, label: `${v} fps` }))} />
        <PropRow label="Duração">
          <span className="font-mono text-[11px]">{fmtTime(ed.duration, ed.fps)}</span>
        </PropRow>
      </Section>
      <Section title="Projeto">
        <PropRow label="Clipes">
          <span className="text-[11px]">{ed.clips.length}</span>
        </PropRow>
        <PropRow label="Faixas">
          <span className="text-[11px]">{ed.tracks.length}</span>
        </PropRow>
        <PropRow label="Marcadores">
          <span className="text-[11px]">{ed.markers.length}</span>
        </PropRow>
      </Section>
    </div>
  )
}

function ClipProps({ clips }: { clips: Clip[] }) {
  const ed = useEditor()
  const pb = usePlayback()
  const first = clips[0]
  const ids = clips.map((c) => c.id)
  const p = first.props
  const multi = clips.length > 1
  const set = (patch: Partial<ClipProps>) => ed.updateProps(ids, patch)
  const kind = first.kind
  const Icon = KIND_ICON[kind]
  const visual = kind === 'video' || kind === 'motion' || kind === 'subtitle'
  const textEffect = !multi && isTextEffectId(first.templateId)

  const kf = (prop: keyof ClipProps) => {
    if (multi) return undefined
    return {
      active: first.keyframes.some((k) => k.prop === prop && Math.abs(k.t - (pb.t - first.start)) < 0.08),
      toggle: () => ed.toggleKeyframe(first.id, prop, pb.t, p[prop] as number),
    }
  }

  const slider = (label: string, prop: keyof ClipProps, min: number, max: number, extra: { step?: number; unit?: string; keyframe?: boolean } = {}) => (
    <PropSlider label={label} value={p[prop] as number} min={min} max={max} step={extra.step} unit={extra.unit} defaultValue={DEFAULTS[prop] as number} onChange={(v) => set({ [prop]: v } as Partial<ClipProps>)} keyframe={extra.keyframe ? kf(prop) : undefined} />
  )

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="flex items-center gap-2 border-b border-border p-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md" style={{ background: `color-mix(in oklab, var(--track-${kind}) 25%, transparent)`, color: `var(--track-${kind})` }}>
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          {multi ? (
            <div className="text-[12px] font-medium">{clips.length} clipes selecionados</div>
          ) : (
            <input aria-label="Nome do clipe" value={first.name} onChange={(e) => ed.updateClips([first.id], { name: e.target.value }, `name:${first.id}`)} className="h-6 w-full truncate rounded border border-transparent bg-transparent px-1 text-[12px] font-medium outline-none hover:border-border focus:border-primary/70 focus:bg-background" />
          )}
          <div className="flex items-center gap-1.5 px-1 text-[10px] text-muted-foreground">
            <span>{KIND_LABEL[kind]}</span>
            {!multi && (
              <>
                <span>·</span>
                <span className="font-mono">{fmtTime(first.start, ed.fps)}</span>
                <span>→</span>
                <span className="font-mono">{first.duration.toFixed(2)}s</span>
              </>
            )}
            {first.ai === 'pending' && <span className="ml-auto rounded bg-ai/15 px-1 text-ai">IA · pendente</span>}
          </div>
        </div>
        <IconButton icon={Trash2} label="Excluir clipe" onClick={ed.deleteSelected} />
      </div>

      {textEffect && <TextEffectProperties clip={first} />}

      {(kind === 'subtitle' || kind === 'motion') && !multi && !textEffect && (
        <Section title="Texto">
          <textarea aria-label="Texto do clipe" rows={3} value={first.text ?? ''} onChange={(e) => ed.updateClips([first.id], { text: e.target.value }, `text:${first.id}`)} className={cn(inputClass, 'h-auto resize-none py-1.5 leading-snug select-text')} />
        </Section>
      )}

      {(kind === 'subtitle' || kind === 'motion') && !textEffect && (
        <Section title="Tipografia">
          <PropSelect label="Fonte" value={p.fontFamily} onChange={(v) => set({ fontFamily: v })} options={FONTS} />
          {slider('Tamanho', 'fontSize', 12, 220, { unit: 'px' })}
          {slider('Peso', 'fontWeight', 300, 900, { step: 100 })}
          <PropColor label="Cor" value={p.color} onChange={(v) => set({ color: v })} />
          {slider('Contorno', 'stroke', 0, 12, { unit: 'px' })}
          <PropRow label="Alinhamento">
            <Segmented value={p.align} onChange={(v) => set({ align: v })} options={[{ value: 'left', icon: AlignLeft, title: 'Esquerda' }, { value: 'center', icon: AlignCenter, title: 'Centro' }, { value: 'right', icon: AlignRight, title: 'Direita' }]} />
          </PropRow>
        </Section>
      )}

      {visual && (
        <Section title="Transformação">
          {slider('Escala', 'scale', 10, 300, { unit: '%', keyframe: true })}
          {slider('Posição X', 'x', -100, 100, { unit: '%', keyframe: true })}
          {slider('Posição Y', 'y', -100, 100, { unit: '%', keyframe: true })}
          {slider('Rotação', 'rotation', -180, 180, { unit: '°', keyframe: true })}
          {slider('Opacidade', 'opacity', 0, 100, { unit: '%', keyframe: true })}
        </Section>
      )}

      {kind === 'video' && (
        <>
          <Section title="Recorte" defaultOpen={false}>
            {slider('Topo', 'cropT', 0, 50, { unit: '%' })}
            {slider('Direita', 'cropR', 0, 50, { unit: '%' })}
            {slider('Base', 'cropB', 0, 50, { unit: '%' })}
            {slider('Esquerda', 'cropL', 0, 50, { unit: '%' })}
          </Section>
          <Section title="Velocidade">
            {slider('Velocidade', 'speed', 0.25, 4, { step: 0.05, unit: '×' })}
            <PropSwitch label="Reproduzir ao contrário" checked={p.reverse} onChange={(v) => set({ reverse: v })} />
          </Section>
          <Section title="Máscara" defaultOpen={false}>
            <PropSelect label="Tipo" value={p.maskType} onChange={(v) => set({ maskType: v as ClipProps['maskType'] })} options={[{ value: 'none', label: 'Nenhuma' }, { value: 'linear', label: 'Gradiente linear' }, { value: 'circle', label: 'Círculo' }, { value: 'rect', label: 'Retângulo' }, { value: 'text', label: 'Texto' }]} />
            {p.maskType !== 'none' && (
              <>
                {slider('Suavização', 'maskFeather', 0, 100, { unit: 'px' })}
                <PropSwitch label="Inverter máscara" checked={p.maskInvert} onChange={(v) => set({ maskInvert: v })} />
              </>
            )}
          </Section>
          <Section title="Correção de cor">
            {slider('Exposição', 'exposure', -100, 100)}
            {slider('Contraste', 'contrast', -100, 100)}
            {slider('Saturação', 'saturation', -100, 100)}
            {slider('Temperatura', 'temperature', -100, 100)}
            {slider('Matiz', 'tint', -100, 100)}
          </Section>
        </>
      )}

      {(kind === 'video' || kind === 'audio') && (
        <Section title="Áudio">
          {slider('Volume', 'volume', -60, 12, { unit: 'dB', keyframe: kind === 'audio' })}
          {slider('Fade in', 'fadeIn', 0, 10, { step: 0.1, unit: 's' })}
          {slider('Fade out', 'fadeOut', 0, 10, { step: 0.1, unit: 's' })}
          <PropSwitch label="Redução de ruído" checked={p.denoise} onChange={(v) => set({ denoise: v })} />
          {p.denoise && slider('Intensidade', 'denoiseAmount', 0, 100, { unit: '%' })}
          {kind === 'audio' && slider('Velocidade', 'speed', 0.25, 4, { step: 0.05, unit: '×' })}
        </Section>
      )}

      {kind === 'effect' && (
        <Section title="Efeito">
          {slider('Intensidade', 'intensity', 0, 100, { unit: '%', keyframe: true })}
          <PropSelect label="Mesclagem" value={p.blend} onChange={(v) => set({ blend: v })} options={['Normal', 'Multiplicar', 'Tela', 'Sobrepor', 'Luz suave']} />
        </Section>
      )}

      {(visual || kind === 'effect') && kind !== 'effect' && (
        <Section title="Animação" defaultOpen={kind !== 'video'}>
          <PropSelect label="Entrada" value={p.animIn} onChange={(v) => set({ animIn: v })} options={ANIMS} />
          <PropSelect label="Saída" value={p.animOut} onChange={(v) => set({ animOut: v })} options={ANIMS} />
          {slider('Duração', 'animDuration', 0.1, 2, { step: 0.05, unit: 's' })}
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Field label="Easing">
                <NativeSelect label="Easing" value={p.easing} onChange={(v) => set({ easing: v })} options={EASINGS} className="h-6 text-[11px]" />
              </Field>
            </div>
            <EasingCurve easing={p.easing} />
          </div>
        </Section>
      )}

      {!multi && (
        <Section title={`Keyframes (${first.keyframes.length})`} defaultOpen={first.keyframes.length > 0}>
          {first.keyframes.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">Mova a agulha da timeline e use o losango ao lado de uma propriedade para criar um keyframe.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {[...first.keyframes].sort((a, b) => a.t - b.t).map((k) => (
                <li key={k.id} className="flex items-center gap-2 rounded-md bg-background/50 px-2 py-1 text-[11px]">
                  <span className="size-1.5 rotate-45 bg-warn" aria-hidden />
                  <span className="flex-1 capitalize">{k.prop}</span>
                  <span className="font-mono text-muted-foreground">{k.t.toFixed(2)}s</span>
                  <span className="w-10 text-right font-mono">{Math.round(k.value * 100) / 100}</span>
                  <button type="button" aria-label="Remover keyframe" onClick={() => ed.removeKeyframe(first.id, k.id)} className="text-muted-foreground hover:text-destructive">
                    <Trash2 className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  )
}

function TextEffectProperties({clip}: {clip: Clip}) {
  const ed = useEditor()
  const templateId = clip.templateId!
  const params = normalizeTextEffectParams(templateId, clip.params ?? {}) as Record<string, any>
  const [textDraft, setTextDraft] = useState(typeof params?.text === 'string' ? params.text : '')
  useEffect(() => setTextDraft(typeof params?.text === 'string' ? params.text : ''), [clip.id, templateId, params?.text])
  if (!params) return null
  const update = (patch: Record<string, unknown>) => {
    const next = normalizeTextEffectParams(templateId, {...params, ...patch})
    if (next) ed.updateClips([clip.id], {params: next})
  }
  const textEffect = templateId === 'E002' || templateId === 'E007'
  const colors = [
    {key: 'textColor', label: 'Texto'},
    {key: 'highlightColor', label: 'Destaque'},
    {key: 'backgroundColor', label: 'Fundo'},
    {key: 'gradientStart', label: 'Gradiente · início'},
    {key: 'gradientEnd', label: 'Gradiente · fim'},
    ...(templateId === 'E007' ? [{key: 'cursorColor', label: 'Cursor'}] : []),
  ]
  return <>
    <Section title="Texto do efeito">
      {textEffect ? <textarea aria-label="Texto do template" rows={4} value={textDraft} onChange={event => {setTextDraft(event.target.value); update({text: event.target.value})}} onBlur={() => {if (!normalizeTextEffectParams(templateId, {...params, text: textDraft})) setTextDraft(params.text)}} className={cn(inputClass, 'h-auto resize-y py-1.5 leading-relaxed select-text')} /> : (params.blocks as {small: string; large: string; white: boolean}[]).map((block, index) => <fieldset key={index} className="flex flex-col gap-1.5 rounded-md border border-border p-2">
        <legend className="px-1 text-[10px] text-muted-foreground">Bloco {index + 1}</legend>
        <input aria-label={`Linha de contexto do bloco ${index + 1}`} value={block.small} onChange={event => update({blocks: params.blocks.map((item: {small: string; large: string; white: boolean}, i: number) => i === index ? {...item, small: event.target.value} : item)})} className={cn(inputClass, 'h-7')} />
        <input aria-label={`Texto principal do bloco ${index + 1}`} value={block.large} onChange={event => update({blocks: params.blocks.map((item: {small: string; large: string; white: boolean}, i: number) => i === index ? {...item, large: event.target.value} : item)})} className={cn(inputClass, 'h-7 font-semibold')} />
        <PropSwitch label="Usar cor sólida no destaque" checked={block.white} onChange={checked => update({blocks: params.blocks.map((item: {small: string; large: string; white: boolean}, i: number) => i === index ? {...item, white: checked} : item)})} />
        {params.blocks.length > 1 && <button type="button" onClick={() => update({blocks: params.blocks.filter((_: unknown, i: number) => i !== index)})} className="self-start text-[10px] text-destructive">Remover bloco</button>}
      </fieldset>)}
      {!textEffect && params.blocks.length < 6 && <button type="button" onClick={() => update({blocks: [...params.blocks, {small: 'Nova ideia', large: 'Em destaque', white: false}]})} className="self-start rounded border border-border px-2 py-1 text-[10px] hover:bg-accent">Adicionar bloco</button>}
    </Section>
    <Section title="Aparência do template">
      <div className="aspect-video overflow-hidden rounded-md border border-border bg-black"><TextEffectPreview templateId={templateId} params={params} /></div>
      <PropSelect label="Posição" value={params.safePosition} onChange={safePosition => update({safePosition})} options={[{value: 'center', label: 'Centro'}, {value: 'upper', label: 'Superior'}, {value: 'lower', label: 'Inferior'}, {value: 'left', label: 'Esquerda'}, {value: 'right', label: 'Direita'}]} />
      <PropSlider label="Veloc. entrada" value={params.entrySpeed} min={1} max={8} step={0.1} unit="×" onChange={entrySpeed => update({entrySpeed})} />
      <p className="text-[10px] leading-relaxed text-muted-foreground">Aumente a velocidade para revelar o texto mais rápido e sincronizá-lo com a fala.</p>
      <PropSelect label="Família" value={params.fontFamily} onChange={fontFamily => update({fontFamily})} options={['Geist', 'Geist Mono', 'Arial', 'Montserrat', 'Georgia', 'Impact', 'Arial Black']} />
      <PropSlider label="Tamanho" value={params.fontScale} min={templateId === 'E003' ? 0.06 : 0.04} max={templateId === 'E003' ? 0.2 : 0.18} step={0.001} onChange={fontScale => update({fontScale})} />
      <PropSlider label="Espessura" value={params.fontWeight} min={300} max={900} step={100} onChange={fontWeight => update({fontWeight})} />
      {textEffect && <>
        <PropSelect label="Quebra" value={params.lineMode} onChange={lineMode => update({lineMode})} options={[{value: 'auto', label: 'Automática'}, {value: 'manual', label: 'Manual'}]} />
        <PropSlider label="Largura" value={params.lineWidth} min={30} max={100} unit="%" onChange={lineWidth => update({lineWidth})} />
        <PropSlider label="Máx. linhas" value={params.maxLines} min={1} max={8} onChange={maxLines => update({maxLines})} />
        <p className="text-[10px] leading-relaxed text-muted-foreground">No modo manual, use quebras de linha no texto acima para definir a divisão.</p>
      </>}
      <PropSelect label="Destaque" value={params.colorMode} onChange={colorMode => update({colorMode})} options={[{value: 'gradient', label: 'Gradiente'}, {value: 'solid', label: 'Cor sólida'}]} />
      <PropSlider label="Fundo" value={params.backgroundOpacity} min={0} max={100} unit="%" onChange={backgroundOpacity => update({backgroundOpacity})} />
      {colors.map(color => <PropColor key={color.key} label={color.label} value={params[color.key]} onChange={value => update({[color.key]: value})} />)}
    </Section>
  </>
}

const DEFAULTS: Partial<ClipProps> = {
  scale: 100, x: 0, y: 0, rotation: 0, opacity: 100, speed: 1, exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, volume: 0, fadeIn: 0, fadeOut: 0, intensity: 100, stroke: 0,
}
