'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent as RPointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, X, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/* ---------------- IconButton ---------------- */

interface IconButtonProps {
  icon: LucideIcon
  label: string
  onClick?: (e: React.MouseEvent) => void
  active?: boolean
  disabled?: boolean
  shortcut?: string
  size?: 'xs' | 'sm' | 'md'
  className?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  iconClassName?: string
}

export function IconButton({
  icon: Icon,
  label,
  onClick,
  active,
  disabled,
  shortcut,
  size = 'sm',
  className,
  side = 'bottom',
  iconClassName,
}: IconButtonProps) {
  const dim = size === 'xs' ? 'size-5' : size === 'sm' ? 'size-7' : 'size-8'
  const ico = size === 'xs' ? 'size-3' : size === 'sm' ? 'size-3.5' : 'size-4'
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            aria-pressed={active}
            disabled={disabled}
            onClick={onClick}
            className={cn(
              'inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none',
              'hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35',
              active && 'bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary',
              dim,
              className,
            )}
          />
        }
      >
        <Icon className={cn(ico, iconClassName)} aria-hidden />
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {shortcut && <span className="ml-1 font-mono text-[10px] opacity-60">{shortcut}</span>}
      </TooltipContent>
    </Tooltip>
  )
}

/* ---------------- Floating / Menus ---------------- */

interface FloatingProps {
  pos: { left?: number; top?: number; right?: number; bottom?: number }
  onClose: () => void
  children: ReactNode
  className?: string
  clamp?: boolean
}

export function Floating({ pos, onClose, children, className, clamp }: FloatingProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [shift, setShift] = useState({ x: 0, y: 0 })

  useLayoutEffect(() => {
    if (!clamp || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    const x = Math.min(0, window.innerWidth - r.right - 8)
    const y = Math.min(0, window.innerHeight - r.bottom - 8)
    setShift({ x, y })
  }, [clamp])

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const blur = () => onClose()
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', blur)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={ref}
      style={{ ...pos, transform: `translate(${shift.x}px, ${shift.y}px)` }}
      className={cn(
        'fixed z-[100] max-h-[70vh] overflow-auto rounded-lg border border-border-strong bg-popover p-1 shadow-2xl shadow-black/60 animate-in fade-in-0 zoom-in-95 duration-100',
        className,
      )}
    >
      {children}
    </div>,
    document.body,
  )
}

export interface MenuItem {
  label?: string
  icon?: LucideIcon
  shortcut?: string
  onSelect?: () => void
  danger?: boolean
  separator?: boolean
  checked?: boolean
  disabled?: boolean
  heading?: string
  hint?: string
}

export function MenuList({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  return (
    <div role="menu" className="min-w-44 text-[12px]">
      {items.map((it, i) => {
        if (it.separator) return <div key={i} className="my-1 h-px bg-border" role="separator" />
        if (it.heading)
          return (
            <div key={i} className="px-2 pt-1.5 pb-1 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
              {it.heading}
            </div>
          )
        const Icon = it.icon
        return (
          <button
            key={i}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={() => {
              it.onSelect?.()
              onClose()
            }}
            className={cn(
              'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-40',
              it.danger && 'text-destructive hover:bg-destructive/10',
            )}
          >
            <span className="flex size-4 shrink-0 items-center justify-center">
              {it.checked ? <Check className="size-3.5 text-primary" /> : Icon ? <Icon className="size-3.5 opacity-70" /> : null}
            </span>
            <span className="flex-1 truncate">{it.label}</span>
            {it.hint && <span className="text-[10px] text-muted-foreground">{it.hint}</span>}
            {it.shortcut && <span className="font-mono text-[10px] text-muted-foreground">{it.shortcut}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  return (
    <Floating pos={{ left: x, top: y }} onClose={onClose} clamp>
      <MenuList items={items} onClose={onClose} />
    </Floating>
  )
}

interface DropdownProps {
  trigger: (open: boolean) => ReactNode
  children: (close: () => void) => ReactNode
  up?: boolean
  alignRight?: boolean
  className?: string
  triggerClassName?: string
  label?: string
}

export function Dropdown({ trigger, children, up, alignRight, className, triggerClassName, label }: DropdownProps) {
  const [rect, setRect] = useState<DOMRect | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setRect(null), [])
  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!rect}
        onClick={() => setRect(rect ? null : btn.current!.getBoundingClientRect())}
        className={cn('outline-none focus-visible:ring-1 focus-visible:ring-ring', triggerClassName)}
      >
        {trigger(!!rect)}
      </button>
      {rect && (
        <Floating
          clamp
          onClose={close}
          className={className}
          pos={{
            ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
            ...(alignRight ? { right: window.innerWidth - rect.right } : { left: rect.left }),
          }}
        >
          {children(close)}
        </Floating>
      )}
    </>
  )
}

export function MenuDropdown({
  items,
  ...rest
}: { items: MenuItem[] } & Omit<DropdownProps, 'children'>) {
  return <Dropdown {...rest}>{(close) => <MenuList items={items} onClose={close} />}</Dropdown>
}

/* ---------------- Modal ---------------- */

export function Modal({
  title,
  description,
  onClose,
  children,
  footer,
  className,
  icon: Icon,
}: {
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  className?: string
  icon?: LucideIcon
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-6 animate-in fade-in-0 duration-150" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn('flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border-strong bg-panel shadow-2xl shadow-black/70 animate-in zoom-in-95 duration-150', className)}
      >
        <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-border px-4">
          {Icon && <Icon className="size-4 text-primary" aria-hidden />}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[13px] font-semibold">{title}</h2>
            {description && <p className="truncate text-[11px] text-muted-foreground">{description}</p>}
          </div>
          <IconButton icon={X} label="Fechar" onClick={onClose} />
        </header>
        <div className="min-h-0 flex-1 overflow-auto">{children}</div>
        {footer && <footer className="flex shrink-0 items-center gap-2 border-t border-border bg-raised/50 px-4 py-3">{footer}</footer>}
      </div>
    </div>,
    document.body,
  )
}

/* ---------------- ResizeHandle ---------------- */

interface ResizeHandleProps {
  axis: 'x' | 'y'
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  invert?: boolean
  onDoubleClick?: () => void
  label?: string
}

export function ResizeHandle({ axis, value, onChange, min, max, invert, onDoubleClick, label }: ResizeHandleProps) {
  const start = useRef<{ p: number; v: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  const down = (e: RPointerEvent) => {
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    start.current = { p: axis === 'x' ? e.clientX : e.clientY, v: value }
    setDragging(true)
  }
  const move = (e: RPointerEvent) => {
    if (!start.current) return
    const d = (axis === 'x' ? e.clientX : e.clientY) - start.current.p
    onChange(Math.max(min, Math.min(max, start.current.v + (invert ? -d : d))))
  }
  const up = () => {
    start.current = null
    setDragging(false)
  }
  const key = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 40 : 10
    const dec = axis === 'x' ? 'ArrowLeft' : 'ArrowUp'
    const inc = axis === 'x' ? 'ArrowRight' : 'ArrowDown'
    if (e.key === dec) onChange(Math.max(min, Math.min(max, value + (invert ? step : -step))))
    if (e.key === inc) onChange(Math.max(min, Math.min(max, value + (invert ? -step : step))))
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label ?? 'Redimensionar painel'}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
      onDoubleClick={onDoubleClick}
      className={cn(
        'group relative z-30 shrink-0 outline-none',
        axis === 'x' ? 'w-px cursor-col-resize bg-border' : 'h-px cursor-row-resize bg-border',
      )}
    >
      <div
        className={cn(
          'absolute transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary/60',
          dragging && 'bg-primary',
          axis === 'x' ? 'inset-y-0 -left-[3px] w-[7px]' : 'inset-x-0 -top-[3px] h-[7px]',
        )}
      />
    </div>
  )
}

/* ---------------- Misc ---------------- */

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'sm',
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label?: string; icon?: LucideIcon; title?: string }[]
  className?: string
  size?: 'sm' | 'md'
}) {
  return (
    <div role="radiogroup" className={cn('inline-flex rounded-md border border-border bg-background/60 p-0.5', className)}>
      {options.map((o) => {
        const Icon = o.icon
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title ?? o.label}
            aria-label={o.title ?? o.label ?? o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1 rounded-[5px] px-2 text-[11px] font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring',
              size === 'sm' ? 'h-5' : 'h-6',
              on && 'bg-raised-2 text-foreground shadow-sm',
            )}
          >
            {Icon && <Icon className="size-3" aria-hidden />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-4 min-w-4 items-center justify-center rounded border border-border-strong bg-raised px-1 font-mono text-[10px] text-muted-foreground">
      {children}
    </kbd>
  )
}

export function PanelHeader({
  title,
  icon: Icon,
  children,
  className,
}: {
  title: string
  icon?: LucideIcon
  children?: ReactNode
  className?: string
}) {
  return (
    <header className={cn('flex h-9 shrink-0 items-center gap-1.5 border-b border-border px-2.5', className)}>
      {Icon && <Icon className="size-3.5 text-muted-foreground" aria-hidden />}
      <h2 className="flex-1 truncate text-[11px] font-semibold tracking-wide text-foreground/90 uppercase">{title}</h2>
      {children}
    </header>
  )
}

export function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ w: width, h: height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex flex-col gap-1', className)}>
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

export const inputClass =
  'h-7 w-full rounded-md border border-border bg-background/70 px-2 text-[12px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 hover:border-border-strong focus:border-primary/70 focus:ring-1 focus:ring-primary/40'

export function NativeSelect({
  value,
  onChange,
  options,
  className,
  label,
}: {
  value: string
  onChange: (v: string) => void
  options: string[] | { value: string; label: string }[]
  className?: string
  label?: string
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(inputClass, 'cursor-pointer appearance-none bg-[length:10px] bg-[right_8px_center] bg-no-repeat pr-6', className)}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%238f8f9c' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
      }}
    >
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value
        const l = typeof o === 'string' ? o : o.label
        return (
          <option key={v} value={v} className="bg-popover">
            {l}
          </option>
        )
      })}
    </select>
  )
}
