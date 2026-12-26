'use client'

import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, Diamond, RotateCcw } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { NativeSelect, inputClass } from './ui-kit'

export function Section({
  title,
  children,
  defaultOpen = true,
  action,
}: {
  title: string
  children: ReactNode
  defaultOpen?: boolean
  action?: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <section className="border-b border-border">
      <div className="flex h-8 items-center pr-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex h-full flex-1 items-center gap-1.5 px-2.5 text-left text-[11px] font-semibold tracking-wide text-foreground/90 uppercase outline-none hover:text-foreground focus-visible:text-primary"
        >
          <ChevronDown className={cn('size-3 text-muted-foreground transition-transform', !open && '-rotate-90')} aria-hidden />
          {title}
        </button>
        {action}
      </div>
      {open && (
        <div id={id} className="flex flex-col gap-2 px-2.5 pb-3">
          {children}
        </div>
      )}
    </section>
  )
}

export function KeyframeButton({ active, onToggle, label }: { active: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      aria-label={`${active ? 'Remover' : 'Adicionar'} keyframe de ${label}`}
      title={`${active ? 'Remover' : 'Adicionar'} keyframe`}
      className={cn('flex size-4 shrink-0 items-center justify-center rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-ring', active ? 'text-warn' : 'text-muted-foreground/50 hover:text-foreground')}
    >
      <Diamond className={cn('size-3', active && 'fill-current')} aria-hidden />
    </button>
  )
}

interface SliderProps {
  label: string
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step?: number
  unit?: string
  defaultValue?: number
  keyframe?: { active: boolean; toggle: () => void }
}

export function PropSlider({ label, value, onChange, min, max, step = 1, unit = '', defaultValue, keyframe }: SliderProps) {
  const id = useId()
  const dec = step < 1 ? (step < 0.1 ? 2 : 1) : 0
  const pct = ((value - min) / (max - min)) * 100
  const scrub = (e: React.PointerEvent) => {
    e.preventDefault()
    const x0 = e.clientX
    const v0 = value
    const move = (ev: PointerEvent) => {
      const d = ((ev.clientX - x0) / 200) * (max - min)
      onChange(Math.max(min, Math.min(max, +(Math.round((v0 + d) / step) * step).toFixed(3))))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  return (
    <div className="flex items-center gap-1.5">
      <label
        htmlFor={id}
        onPointerDown={scrub}
        onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue)}
        title="Arraste para ajustar · clique duplo para restaurar"
        className="w-[72px] shrink-0 cursor-ew-resize truncate text-[11px] text-muted-foreground hover:text-foreground"
      >
        {label}
      </label>
      <input
        id={id}
        type="range"
        className="eu-range min-w-0 flex-1"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--fill' as string]: `${pct}%` }}
        onChange={(e) => onChange(+e.target.value)}
      />
      <div className="relative w-[58px] shrink-0">
        <input
          aria-label={`${label} (valor)`}
          type="number"
          min={min}
          max={max}
          step={step}
          value={+value.toFixed(dec)}
          onChange={(e) => e.target.value !== '' && onChange(Math.max(min, Math.min(max, +e.target.value)))}
          className={cn(inputClass, 'h-6 [appearance:textfield] px-1.5 text-right font-mono text-[11px] [&::-webkit-inner-spin-button]:appearance-none', unit && 'pr-5')}
        />
        {unit && <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-muted-foreground">{unit}</span>}
      </div>
      {keyframe ? <KeyframeButton active={keyframe.active} onToggle={keyframe.toggle} label={label} /> : <span className="size-4 shrink-0" />}
    </div>
  )
}

export function PropRow({ label, children, onReset }: { label: string; children: ReactNode; onReset?: () => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-[72px] shrink-0 truncate text-[11px] text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">{children}</div>
      {onReset && (
        <button type="button" onClick={onReset} aria-label={`Restaurar ${label}`} className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/60 hover:text-foreground">
          <RotateCcw className="size-3" aria-hidden />
        </button>
      )}
    </div>
  )
}

export function PropSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId()
  return (
    <div className="flex items-center gap-1.5">
      <label htmlFor={id} className="flex-1 cursor-pointer text-[11px] text-muted-foreground">
        {label}
      </label>
      <Switch id={id} size="sm" checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

export function PropSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: string[] | { value: string; label: string }[] }) {
  return (
    <PropRow label={label}>
      <NativeSelect label={label} value={value} onChange={onChange} options={options} className="h-6 text-[11px]" />
    </PropRow>
  )
}

export function PropColor({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <PropRow label={label}>
      <label className="flex h-6 w-6 shrink-0 cursor-pointer overflow-hidden rounded-md border border-border-strong" style={{ background: value }}>
        <span className="sr-only">{label}</span>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="size-full cursor-pointer opacity-0" />
      </label>
      <input aria-label={`${label} (hex)`} value={value} onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && onChange(e.target.value)} className={cn(inputClass, 'h-6 font-mono text-[11px] uppercase')} />
    </PropRow>
  )
}

/* Curva de easing */
const CURVES: Record<string, [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
  spring: [0.34, 1.56, 0.64, 1],
}

export function EasingCurve({ easing }: { easing: string }) {
  const [x1, y1, x2, y2] = CURVES[easing] ?? CURVES['ease-out']
  const W = 56
  const H = 40
  const px = (x: number) => 6 + x * (W - 12)
  const py = (y: number) => H - 6 - y * (H - 12)
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="shrink-0 rounded-md border border-border bg-background/60" role="img" aria-label={`Curva ${easing}`}>
      <line x1={px(0)} y1={py(0)} x2={px(x1)} y2={py(y1)} stroke="currentColor" className="text-muted-foreground/40" strokeWidth="1" />
      <line x1={px(1)} y1={py(1)} x2={px(x2)} y2={py(y2)} stroke="currentColor" className="text-muted-foreground/40" strokeWidth="1" />
      <path d={`M${px(0)} ${py(0)}C${px(x1)} ${py(y1)} ${px(x2)} ${py(y2)} ${px(1)} ${py(1)}`} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" />
      <circle cx={px(x1)} cy={py(y1)} r="2" fill="var(--primary)" />
      <circle cx={px(x2)} cy={py(y2)} r="2" fill="var(--primary)" />
    </svg>
  )
}
