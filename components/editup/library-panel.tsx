'use client'

import { useMemo, useRef, useState, type DragEvent } from 'react'
import {
  ArrowRightFromLine,
  BarChart3,
  Bell,
  Blend,
  BookImage,
  Circle,
  Cloud,
  CloudCheck,
  CloudOff,
  CloudUpload,
  Copy,
  Crosshair,
  Disc,
  Droplets,
  Film,
  Folder,
  FolderOpen,
  Grip,
  Hash,
  HardDrive,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  LayoutTemplate,
  List,
  Loader,
  Moon,
  MoveHorizontal,
  MoveUpRight,
  Music,
  Palette,
  PanelBottom,
  PanelLeftClose,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Shapes,
  Trash2,
  Type,
  Upload,
  Vibrate,
  Wand2,
  Zap,
  ZoomIn,
  ChevronRight,
  Download,
  type LucideIcon,
} from 'lucide-react'
import { useEditor, usePlaybackControls } from '@/lib/editup/store'
import {
  type AspectId,
  type LibraryItem,
  type LibraryTab,
  type SyncState,
  fmtDuration,
  uid,
} from '@/lib/editup/types'
import {
  AUDIO_ITEMS,
  DROPBOX_ITEMS,
  EFFECT_ITEMS,
  LOCAL_ITEMS,
  MOTION_ITEMS,
  REFERENCE_ITEMS,
  TEMPLATE_ITEMS,
  TEXT_ITEMS,
  TRANSITION_ITEMS,
} from '@/lib/editup/mock-data'
import { cn } from '@/lib/utils'
import Dropbox from '../Dropbox'
import { ContextMenu, IconButton, PanelHeader, Segmented, type MenuItem } from './ui-kit'
import { Waveform } from './waveform'
import {TextEffectPreview} from './text-effect-preview'

const ICONS: Record<string, LucideIcon> = {
  PanelBottom, Type, Hash, Loader, Heart, Bell, BarChart3, MoveUpRight, Palette, ZoomIn, Droplets, Grip, Circle,
  Crosshair, Zap, Vibrate, Blend, Scissors, ArrowRightFromLine, Moon, Disc, MoveHorizontal,
}

const TABS: { id: LibraryTab; label: string; icon: LucideIcon }[] = [
  { id: 'local', label: 'Arquivos locais', icon: HardDrive },
  { id: 'dropbox', label: 'Dropbox', icon: Cloud },
  { id: 'motions', label: 'Motions', icon: Shapes },
  { id: 'textos', label: 'Textos', icon: Type },
  { id: 'audios', label: 'Áudios', icon: Music },
  { id: 'efeitos', label: 'Efeitos', icon: Wand2 },
  { id: 'transicoes', label: 'Transições', icon: Blend },
  { id: 'referencias', label: 'Referências', icon: BookImage },
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
]

const DRAG_MIME = 'application/x-editup-items'

function SyncBadge({ state, className }: { state: SyncState; className?: string }) {
  const map = {
    synced: { Icon: CloudCheck, cls: 'text-ai', label: 'Sincronizado' },
    syncing: { Icon: RefreshCw, cls: 'text-primary animate-spin', label: 'Sincronizando' },
    cloud: { Icon: Cloud, cls: 'text-muted-foreground', label: 'Somente na nuvem' },
    error: { Icon: CloudOff, cls: 'text-destructive', label: 'Erro de sincronização' },
  }[state]
  return (
    <span title={map.label} className={cn('inline-flex', className)}>
      <map.Icon className={cn('size-3', map.cls)} aria-label={map.label} />
    </span>
  )
}

function startDrag(e: DragEvent, items: LibraryItem[]) {
  e.dataTransfer.setData(DRAG_MIME, JSON.stringify(items))
  e.dataTransfer.effectAllowed = 'copy'
}

/* ---------------- Rail + painel ---------------- */

export function LibraryPanel() {
  const ed = useEditor()
  const open = ed.libOpen

  return (
    <div className="flex h-full min-w-0 bg-panel">
      <nav aria-label="Categorias da biblioteca" className="flex w-10 shrink-0 flex-col items-center gap-0.5 border-r border-border bg-background/40 py-1.5">
        {TABS.map((t) => (
          <IconButton
            key={t.id}
            icon={t.icon}
            label={t.label}
            side="right"
            size="md"
            active={open && ed.libTab === t.id}
            onClick={() => {
              if (open && ed.libTab === t.id) ed.set({ libOpen: false })
              else ed.set({ libTab: t.id, libOpen: true })
            }}
          />
        ))}
      </nav>
      {open && <LibraryContent />}
    </div>
  )
}

function LibraryContent() {
  const ed = useEditor()
  const tab = ed.libTab
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const current = TABS.find((t) => t.id === tab)!

  return (
    <section aria-label={current.label} className="flex min-w-0 flex-1 flex-col">
      <PanelHeader title={current.label} icon={current.icon}>
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'grid', icon: LayoutGrid, title: 'Grade' },
            { value: 'list', icon: List, title: 'Lista' },
          ]}
        />
        <IconButton icon={PanelLeftClose} label="Recolher painel" onClick={() => ed.set({ libOpen: false })} />
      </PanelHeader>
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-2.5 py-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            aria-label="Pesquisar na biblioteca"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar…"
            className="h-7 w-full rounded-md border border-border bg-background/70 pr-2 pl-7 text-[12px] outline-none placeholder:text-muted-foreground/70 focus:border-primary/70 focus:ring-1 focus:ring-primary/40"
          />
        </div>
      </div>
      {tab === 'local' && <FileBrowser key="local" source="local" initial={[]} query={query} view={view} />}
      {tab === 'dropbox' && <div className="min-h-0 flex-1 overflow-auto p-2 text-xs"><Dropbox onImport={(file: File) => ed.importFiles([file])} openCloud={() => ed.set({dialog:'projects'})} openSettings={() => ed.set({dialog:'settings'})} query={query} /></div>}
      {tab === 'motions' && <PresetGrid items={MOTION_ITEMS} query={query} view={view} variant="motion" />}
      {tab === 'textos' && <PresetGrid items={TEXT_ITEMS} query={query} view={view} variant="text" />}
      {tab === 'audios' && <PresetGrid items={AUDIO_ITEMS} query={query} view="list" variant="audio" />}
      {tab === 'efeitos' && <PresetGrid items={EFFECT_ITEMS} query={query} view={view} variant="icon" />}
      {tab === 'transicoes' && <PresetGrid items={TRANSITION_ITEMS} query={query} view={view} variant="icon" />}
      {tab === 'referencias' && <PresetGrid items={REFERENCE_ITEMS} query={query} view={view} variant="image" />}
      {tab === 'templates' && <PresetGrid items={TEMPLATE_ITEMS} query={query} view={view} variant="template" />}
    </section>
  )
}

/* ---------------- Navegador de arquivos (local / Dropbox) ---------------- */

function ItemThumb({ item, className }: { item: LibraryItem; className?: string }) {
  if (item.kind === 'folder')
    return (
      <div className={cn('flex items-center justify-center bg-raised-2/60', className)}>
        <Folder className="size-1/3 min-h-5 min-w-5 fill-primary/20 text-primary" aria-hidden />
      </div>
    )
  if (item.kind === 'audio')
    return (
      <div className={cn('flex items-center justify-center overflow-hidden bg-track-audio/10', className)}>
        <Waveform seed={item.id} className="h-3/5 w-full px-1 text-track-audio/80" barWidth={2} gap={1.5} />
      </div>
    )
  return (
    <div className={cn('overflow-hidden bg-raised-2', className)}>
      {item.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.thumb || '/placeholder.svg'} alt="" draggable={false} className="size-full object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center">
          <Film className="size-5 text-muted-foreground" aria-hidden />
        </div>
      )}
    </div>
  )
}

function FileBrowser({
  source,
  initial,
  query,
  view,
}: {
  source: 'local' | 'dropbox'
  initial: LibraryItem[]
  query: string
  view: 'grid' | 'list'
}) {
  const ed = useEditor()
  const pb = usePlaybackControls()
  const [items, setItems] = useState(initial)
  const liveItems: LibraryItem[] = source === 'local' ? ed.media.map(a => ({ id: a.id, name: a.name, kind: a.kind, duration: a.duration, thumb: a.kind === 'image' ? a.url : undefined, size: `${(a.file.size / 1048576).toFixed(1)} MB` })) : []
  const shownItems = source === 'local' ? [...liveItems, ...items] : items
  const [path, setPath] = useState<string[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [last, setLast] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; item: LibraryItem | null } | null>(null)
  const [dropping, setDropping] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)

  const currentId = path[path.length - 1] ?? null
  const q = query.trim().toLowerCase()

  const visible = useMemo(() => {
    const list = q ? shownItems.filter((i) => i.kind !== 'folder' && i.name.toLowerCase().includes(q)) : shownItems.filter((i) => (i.parent ?? null) === currentId)
    return [...list].sort((a, b) => (a.kind === 'folder' ? 0 : 1) - (b.kind === 'folder' ? 0 : 1) || a.name.localeCompare(b.name))
  }, [shownItems, currentId, q])

  const crumbs = [{ id: null as string | null, name: source === 'local' ? 'Meu computador' : 'Dropbox' }, ...path.map((id) => ({ id, name: shownItems.find((i) => i.id === id)?.name ?? '' }))]

  const select = (item: LibraryItem, e: React.MouseEvent) => {
    if (e.shiftKey && last) {
      const a = visible.findIndex((i) => i.id === last)
      const b = visible.findIndex((i) => i.id === item.id)
      const [s, t] = a < b ? [a, b] : [b, a]
      setSelected(visible.slice(s, t + 1).map((i) => i.id))
    } else if (e.metaKey || e.ctrlKey) {
      setSelected((s) => (s.includes(item.id) ? s.filter((x) => x !== item.id) : [...s, item.id]))
      setLast(item.id)
    } else {
      setSelected([item.id])
      setLast(item.id)
    }
  }

  const open = (item: LibraryItem) => {
    if (item.kind === 'folder') {
      setPath((p) => [...p, item.id])
      setSelected([])
    } else ed.addFromLibrary([item], pb.getT())
  }

  const importFiles = async (files: FileList | File[]) => {
    if (!files.length) return
    try { await ed.importFiles(Array.from(files)) }
    catch (error) { window.alert(error instanceof Error ? error.message : 'Falha ao importar arquivo.') }
  }

  const onDragEnter = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return
    dragDepth.current++
    setDropping(true)
  }
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDropping(false)
  }
  const onDrop = (e: DragEvent) => {
    if (!e.dataTransfer.files?.length) return
    e.preventDefault()
    dragDepth.current = 0
    setDropping(false)
    importFiles(e.dataTransfer.files)
  }

  const itemMenu = (item: LibraryItem): MenuItem[] => {
    const sel = selected.includes(item.id) ? shownItems.filter((i) => selected.includes(i.id) && i.kind !== 'folder') : [item]
    return [
      item.kind === 'folder'
        ? { label: 'Abrir pasta', icon: FolderOpen, onSelect: () => open(item) }
        : { label: sel.length > 1 ? `Adicionar ${sel.length} à timeline` : 'Adicionar à timeline', icon: Plus, shortcut: '2×', onSelect: () => ed.addFromLibrary(sel, pb.getT()) },
      { label: 'Renomear', icon: Pencil, shortcut: 'F2', onSelect: () => setRenaming(item.id) },
      { label: 'Duplicar', icon: Copy, onSelect: () => setItems((s) => [...s, { ...item, id: uid('dup'), name: item.name.replace(/(\.\w+)?$/, ' (cópia)$1') }]) },
      ...(source === 'dropbox'
        ? ([
            { separator: true },
            { label: 'Sincronizar agora', icon: RefreshCw, onSelect: () => setItems((s) => s.map((i) => (i.id === item.id ? { ...i, sync: 'syncing' as const } : i))) },
            { label: 'Disponibilizar offline', icon: Download },
          ] as MenuItem[])
        : []),
      { separator: true },
      { label: 'Remover da biblioteca', icon: Trash2, danger: true, onSelect: () => setItems((s) => s.filter((i) => !(selected.includes(i.id) || i.id === item.id))) },
    ]
  }

  const syncCounts = items.reduce((a, i) => ({ ...a, [i.sync ?? 'x']: (a[i.sync ?? 'x'] ?? 0) + 1 }), {} as Record<string, number>)

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={onDrop}
    >
      {source === 'dropbox' && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border bg-background/30 px-2.5 py-1.5 text-[11px]">
          <span className="flex size-5 items-center justify-center rounded bg-primary/15 text-primary">
            <Cloud className="size-3" aria-hidden />
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate font-medium">Dropbox</div>
            <div className="text-[10px] text-muted-foreground">
              {'Use Configurações para conectar'} · {syncCounts.error ? `${syncCounts.error} com erro` : '14:32'}
            </div>
          </div>
          <IconButton icon={RefreshCw} label="Sincronizar tudo" onClick={() => setItems((s) => s.map((i) => (i.sync === 'cloud' || i.sync === 'error' ? { ...i, sync: 'syncing' as const } : i)))} />
        </div>
      )}

      <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1">
        <nav aria-label="Caminho" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden text-[11px]">
          {crumbs.map((c, i) => (
            <span key={String(c.id)} className="flex min-w-0 items-center gap-0.5">
              {i > 0 && <ChevronRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />}
              <button
                type="button"
                onClick={() => {
                  setPath(path.slice(0, i))
                  setSelected([])
                }}
                className={cn('truncate rounded px-1 py-0.5 hover:bg-accent', i === crumbs.length - 1 ? 'text-foreground' : 'text-muted-foreground')}
              >
                {c.name}
              </button>
            </span>
          ))}
        </nav>
        <input ref={fileInput} type="file" multiple accept="video/*,audio/*,image/*" className="hidden" onChange={(e) => e.target.files && importFiles(e.target.files)} />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="flex h-6 items-center gap-1 rounded-md bg-accent px-2 text-[11px] font-medium hover:bg-raised-2"
        >
          <Upload className="size-3" aria-hidden /> Importar
        </button>
      </div>

      <div
        className="min-h-0 flex-1 overflow-auto p-2"
        onPointerDown={(e) => e.target === e.currentTarget && setSelected([])}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault()
            setMenu({ x: e.clientX, y: e.clientY, item: null })
          }
        }}
      >
        {visible.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-muted-foreground">
            <CloudUpload className="size-7" aria-hidden />
            <p className="text-[12px]">{q ? 'Nenhum arquivo encontrado.' : 'Pasta vazia. Arraste arquivos para cá para importar.'}</p>
          </div>
        ) : view === 'grid' ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
            {visible.map((item) => {
              const on = selected.includes(item.id)
              return (
                <li key={item.id}>
                  <div
                    role="option"
                    aria-selected={on}
                    tabIndex={0}
                    draggable={item.kind !== 'folder'}
                    onDragStart={(e) => startDrag(e, on ? shownItems.filter((i) => selected.includes(i.id) && i.kind !== 'folder') : [item])}
                    onClick={(e) => select(item, e)}
                    onDoubleClick={() => open(item)}
                    onKeyDown={(e) => e.key === 'Enter' && open(item)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      if (!on) setSelected([item.id])
                      setMenu({ x: e.clientX, y: e.clientY, item })
                    }}
                    className={cn('group rounded-md p-1 outline-none transition-colors hover:bg-accent/60 focus-visible:ring-1 focus-visible:ring-ring', on && 'bg-primary/15 ring-1 ring-primary/60 hover:bg-primary/20')}
                  >
                    <div className="relative">
                      <ItemThumb item={item} className="aspect-video rounded-[5px]" />
                      {item.duration != null && item.kind !== 'folder' && (
                        <span className="absolute right-1 bottom-1 rounded bg-black/75 px-1 font-mono text-[10px] leading-4 text-white">{fmtDuration(item.duration)}</span>
                      )}
                      {item.sync && <SyncBadge state={item.sync} className="absolute top-1 right-1 rounded-full bg-black/70 p-0.5" />}
                      {item.kind === 'image' && <ImageIcon className="absolute top-1 left-1 size-3 text-white/80" aria-hidden />}
                    </div>
                    {renaming === item.id ? (
                      <RenameInput item={item} onDone={(name) => { setItems((s) => s.map((i) => (i.id === item.id ? { ...i, name } : i))); setRenaming(null) }} />
                    ) : (
                      <div className="mt-1 truncate text-[11px] leading-tight" title={item.name}>
                        {item.name}
                      </div>
                    )}
                    <div className="truncate text-[10px] text-muted-foreground">{item.kind === 'folder' ? item.meta : item.size}</div>
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <ul role="listbox" aria-multiselectable className="flex flex-col gap-px">
            {visible.map((item) => {
              const on = selected.includes(item.id)
              return (
                <li key={item.id}>
                  <div
                    role="option"
                    aria-selected={on}
                    tabIndex={0}
                    draggable={item.kind !== 'folder'}
                    onDragStart={(e) => startDrag(e, on ? shownItems.filter((i) => selected.includes(i.id) && i.kind !== 'folder') : [item])}
                    onClick={(e) => select(item, e)}
                    onDoubleClick={() => open(item)}
                    onKeyDown={(e) => e.key === 'Enter' && open(item)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      if (!on) setSelected([item.id])
                      setMenu({ x: e.clientX, y: e.clientY, item })
                    }}
                    className={cn('flex items-center gap-2 rounded-md px-1.5 py-1 outline-none hover:bg-accent/60 focus-visible:ring-1 focus-visible:ring-ring', on && 'bg-primary/15 ring-1 ring-primary/60')}
                  >
                    <ItemThumb item={item} className="h-7 w-12 shrink-0 rounded-[4px]" />
                    <div className="min-w-0 flex-1">
                      {renaming === item.id ? (
                        <RenameInput item={item} onDone={(name) => { setItems((s) => s.map((i) => (i.id === item.id ? { ...i, name } : i))); setRenaming(null) }} />
                      ) : (
                        <div className="truncate text-[12px]">{item.name}</div>
                      )}
                      <div className="truncate text-[10px] text-muted-foreground">{item.kind === 'folder' ? item.meta : item.size}</div>
                    </div>
                    {item.duration != null && item.kind !== 'folder' && <span className="font-mono text-[10px] text-muted-foreground">{fmtDuration(item.duration)}</span>}
                    {item.sync && <SyncBadge state={item.sync} />}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <footer className="flex h-6 shrink-0 items-center justify-between border-t border-border px-2.5 text-[10px] text-muted-foreground">
        <span>{visible.length} itens</span>
        <span>{selected.length > 0 ? `${selected.length} selecionado${selected.length > 1 ? 's' : ''}` : 'Ctrl/Shift para seleção múltipla'}</span>
      </footer>

      {dropping && (
        <div className="pointer-events-none absolute inset-1 z-20 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary bg-background/85 backdrop-blur-sm">
          <CloudUpload className="size-8 text-primary" aria-hidden />
          <p className="text-[12px] font-medium">Solte para importar na pasta atual</p>
          <p className="text-[11px] text-muted-foreground">Vídeo, áudio e imagens</p>
        </div>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={menu.item ? itemMenu(menu.item) : [{ label: 'Importar arquivos…', icon: Upload, onSelect: () => fileInput.current?.click() }, { label: 'Atualizar', icon: RefreshCw }]} />}
    </div>
  )
}

function RenameInput({ item, onDone }: { item: LibraryItem; onDone: (name: string) => void }) {
  const [v, setV] = useState(item.name)
  return (
    <input
      autoFocus
      aria-label="Novo nome"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => onDone(v.trim() || item.name)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onDone(v.trim() || item.name)
        if (e.key === 'Escape') onDone(item.name)
        e.stopPropagation()
      }}
      onClick={(e) => e.stopPropagation()}
      className="mt-1 h-5 w-full rounded border border-primary/70 bg-background px-1 text-[11px] outline-none"
    />
  )
}

/* ---------------- Grades de presets ---------------- */

type Variant = 'motion' | 'text' | 'audio' | 'icon' | 'image' | 'template'

function PresetGrid({ items, query, view, variant }: { items: LibraryItem[]; query: string; view: 'grid' | 'list'; variant: Variant }) {
  const ed = useEditor()
  const pb = usePlaybackControls()
  const [selected, setSelected] = useState<string | null>(null)
  const q = query.trim().toLowerCase()
  const list = items.filter((i) => i.name.toLowerCase().includes(q))

  const apply = (item: LibraryItem) => {
    if (item.kind === 'template' && item.aspect) ed.setAspect(item.aspect as AspectId)
    else ed.addFromLibrary([item], pb.getT())
  }

  const hint =
    variant === 'template'
      ? 'Clique duplo aplica a proporção do modelo'
      : variant === 'icon' && items[0]?.kind === 'transition'
        ? 'Arraste para o início de um clipe'
        : 'Arraste para a timeline ou dê clique duplo'

  const common = (item: LibraryItem) => ({
    draggable: true,
    tabIndex: 0,
    onDragStart: (e: DragEvent) => startDrag(e, [item]),
    onClick: () => setSelected(item.id),
    onDoubleClick: () => apply(item),
    onKeyDown: (e: React.KeyboardEvent) => e.key === 'Enter' && apply(item),
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {list.length === 0 && <p className="p-6 text-center text-[12px] text-muted-foreground">{q ? 'Nada encontrado.' : 'Nenhum item disponível nesta categoria.'}</p>}
        {variant === 'audio' || view === 'list' ? (
          <ul className="flex flex-col gap-px">
            {list.map((item) => {
              const Icon = item.icon ? ICONS[item.icon] : undefined
              return (
                <li key={item.id}>
                  <div {...common(item)} className={cn('flex items-center gap-2 rounded-md px-1.5 py-1.5 outline-none hover:bg-accent/60 focus-visible:ring-1 focus-visible:ring-ring', selected === item.id && 'bg-primary/15 ring-1 ring-primary/60')}>
                    {item.kind === 'audio' ? (
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-track-audio/15 text-track-audio">
                        <Play className="size-3 fill-current" aria-hidden />
                      </span>
                    ) : item.thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.thumb || '/placeholder.svg'} alt="" className="h-7 w-12 shrink-0 rounded-[4px] object-cover" />
                    ) : (
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-raised-2 text-primary">{Icon ? <Icon className="size-3.5" aria-hidden /> : <Type className="size-3.5" aria-hidden />}</span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px]">{item.name}</div>
                      <div className="truncate text-[10px] text-muted-foreground">{item.meta}</div>
                    </div>
                    {item.kind === 'audio' && <Waveform seed={item.id} className="h-4 w-14 text-track-audio/70" barWidth={2} gap={1.5} />}
                    {item.duration != null && <span className="font-mono text-[10px] text-muted-foreground">{item.duration < 10 ? `${item.duration}s` : fmtDuration(item.duration)}</span>}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <ul className={cn('grid gap-2', variant === 'template' ? 'grid-cols-2' : 'grid-cols-[repeat(auto-fill,minmax(84px,1fr))]')}>
            {list.map((item) => {
              const Icon = item.icon ? ICONS[item.icon] : undefined
              const on = selected === item.id
              return (
                <li key={item.id}>
                  <div {...common(item)} className={cn('rounded-md p-1 outline-none hover:bg-accent/60 focus-visible:ring-1 focus-visible:ring-ring', on && 'bg-primary/15 ring-1 ring-primary/60')}>
                    {variant === 'image' || variant === 'template' ? (
                      <div className={cn('relative flex items-center justify-center overflow-hidden rounded-[5px] bg-black/40', variant === 'template' ? 'h-24' : 'aspect-video')}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.thumb || '/placeholder.svg'}
                          alt=""
                          draggable={false}
                          className={cn('object-cover', variant === 'template' ? ASPECT_CLASS[item.aspect ?? '16:9'] : 'size-full')}
                        />
                        {item.aspect && <span className="absolute top-1 left-1 rounded bg-black/75 px-1 font-mono text-[10px] leading-4 text-white">{item.aspect}</span>}
                        {item.duration != null && <span className="absolute right-1 bottom-1 rounded bg-black/75 px-1 font-mono text-[10px] leading-4 text-white">{fmtDuration(item.duration)}</span>}
                      </div>
                    ) : variant === 'text' ? (
                      <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-[5px] bg-raised-2 px-1 text-center">
                        {item.textEffectId ? (
                          <TextEffectPreview templateId={item.textEffectId} params={item.params ?? {}} className="pointer-events-none absolute inset-0" />
                        ) : (
                          <span className={cn('line-clamp-2 text-[15px] leading-tight', item.name.includes('Citação') ? 'font-serif italic' : 'font-extrabold')} style={item.name.includes('destaque') ? { WebkitTextStroke: '1px var(--primary)', color: 'white' } : undefined}>
                            {item.sample}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="relative flex aspect-video flex-col items-center justify-center gap-1 overflow-hidden rounded-[5px] bg-raised-2">
                        {Icon && <Icon className="size-5 text-primary" aria-hidden />}
                        {item.sample && variant === 'motion' && <span className="max-w-full truncate px-1 text-[10px] font-semibold text-foreground/80">{item.sample}</span>}
                        {item.duration != null && <span className="absolute right-1 bottom-1 rounded bg-black/75 px-1 font-mono text-[10px] leading-4 text-white">{item.duration}s</span>}
                      </div>
                    )}
                    <div className="mt-1 truncate text-[11px] leading-tight" title={item.name}>
                      {item.name}
                    </div>
                    {item.meta && <div className="truncate text-[10px] text-muted-foreground">{item.meta}</div>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <footer className="flex h-6 shrink-0 items-center border-t border-border px-2.5 text-[10px] text-muted-foreground">{hint}</footer>
    </div>
  )
}

const ASPECT_CLASS: Record<string, string> = {
  '16:9': 'aspect-video h-auto w-full',
  '9:16': 'aspect-[9/16] h-full w-auto',
  '1:1': 'aspect-square h-full w-auto',
  '4:5': 'aspect-[4/5] h-full w-auto',
  '21:9': 'aspect-[21/9] h-auto w-full',
}
