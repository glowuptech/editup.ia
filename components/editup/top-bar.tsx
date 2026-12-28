'use client'

import {
  Cloud,
  Download,
  FolderKanban,
  Loader2,
  PanelLeft,
  PanelRight,
  Redo2,
  Save,
  Settings,
  Sparkles,
  Undo2,
  Wand2,
  Check,
} from 'lucide-react'
import { useEditor } from '@/lib/editup/store'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { IconButton } from './ui-kit'

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn('size-5', className)} aria-hidden>
      <rect width="24" height="24" rx="6" className="fill-primary" />
      <path d="M8 6.5v11l9.5-5.5L8 6.5Z" className="fill-primary-foreground" />
      <path d="M17.5 4.2l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6.6-1.5Z" className="fill-primary-foreground" />
    </svg>
  )
}

export function TopBar() {
  const ed = useEditor()

  const status =
    ed.saveStatus === 'saving' ? (
      <span className="flex items-center gap-1 text-muted-foreground">
        <Loader2 className="size-3 animate-spin" aria-hidden /> Salvando…
      </span>
    ) : ed.saveStatus === 'unsaved' ? (
      <span className="flex items-center gap-1.5 text-warn" role="status">
        <span className="size-1.5 rounded-full bg-warn" aria-hidden /> Alterações não salvas
      </span>
    ) : (
      <span className="flex items-center gap-1 text-muted-foreground" role="status">
        <Check className="size-3 text-ai" aria-hidden /> {ed.lastSaved ? `Salvo às ${ed.lastSaved}` : 'Novo projeto'}
      </span>
    )

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border bg-panel px-3">
      <div className="flex items-center gap-2 pr-1">
        <Logo />
        <span className="text-[13px] font-semibold tracking-tight">
          EditUp<span className="text-primary">.IA</span>
        </span>
      </div>

      <div className="mx-1 h-4 w-px bg-border" />

      <div className="flex min-w-0 items-center gap-3">
        <input
          aria-label="Nome do projeto"
          value={ed.projectName}
          onChange={(e) => ed.set({ projectName: e.target.value, dirty: true, saveStatus: 'unsaved' })}
          style={{ width: `${Math.min(46, Math.max(12, ed.projectName.length + 1))}ch` }}
          className="h-7 max-w-[34vw] truncate rounded-md border border-transparent bg-transparent px-2 text-[12px] font-medium outline-none hover:border-border focus:border-primary/70 focus:bg-background"
        />
        <div className="hidden text-[11px] xl:block">{status}</div>
      </div>

      <div className="mx-1 h-4 w-px bg-border" />

      <div className="flex items-center gap-0.5">
        <IconButton icon={Undo2} label="Desfazer" shortcut="Ctrl+Z" onClick={ed.undo} disabled={!ed.canUndo} />
        <IconButton icon={Redo2} label="Refazer" shortcut="Ctrl+Shift+Z" onClick={ed.redo} disabled={!ed.canRedo} />
      </div>

      <button
        type="button"
        onClick={() => ed.set({ dialog: 'projects' })}
        className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <FolderKanban className="size-3.5" aria-hidden /> Projetos
      </button>

      <div className="flex-1" />

      <div className="hidden items-center gap-2 text-[11px] text-muted-foreground lg:flex">
        <Cloud className="size-3.5" aria-hidden />
        <label htmlFor="autosave" className="cursor-pointer">
          Salvamento automático
        </label>
        <Switch id="autosave" size="sm" checked={ed.autosave} onCheckedChange={(v) => ed.set({ autosave: v })} />
      </div>

      <div className="mx-1 h-4 w-px bg-border" />

      <div className="flex items-center gap-0.5">
        <IconButton icon={PanelLeft} label="Biblioteca de mídia" active={ed.libOpen} onClick={() => ed.set({ libOpen: !ed.libOpen })} />
        <IconButton icon={Sparkles} label="Copiloto de IA" active={ed.copOpen} onClick={() => ed.set({ copOpen: !ed.copOpen })} />
        <IconButton icon={PanelRight} label="Ajustes" active={ed.inspOpen} onClick={() => ed.set({ inspOpen: !ed.inspOpen })} />
      </div>

      <div className="mx-1 h-4 w-px bg-border" />

      <button
        type="button"
        onClick={() => ed.set({ dialog: 'autoedit' })}
        className="flex h-7 items-center gap-1.5 rounded-md border border-primary/50 bg-primary/10 px-2.5 text-[12px] font-medium text-primary transition-colors hover:bg-primary/20"
      >
        <Wand2 className="size-3.5" aria-hidden /> AutoEdit
      </button>
      <button
        type="button"
        onClick={ed.save}
        disabled={ed.saveStatus === 'saved'}
        className="flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12px] font-medium transition-colors hover:border-border-strong hover:bg-accent disabled:opacity-45"
      >
        <Save className="size-3.5" aria-hidden /> Salvar
      </button>
      <button
        type="button"
        onClick={() => ed.set({ dialog: 'export' })}
        className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-3 text-[12px] font-semibold text-primary-foreground transition-colors hover:bg-primary/85"
      >
        <Download className="size-3.5" aria-hidden /> Exportar
      </button>
      <IconButton icon={Settings} label="Configurações" onClick={() => ed.set({ dialog: 'settings' })} />
    </header>
  )
}
