'use client'

import { useEffect } from 'react'
import { useEditor, usePlaybackControls } from '@/lib/editup/store'
import { cn } from '@/lib/utils'
import { TopBar } from './top-bar'
import { LibraryPanel } from './library-panel'
import { MonitorPanel } from './monitor-panel'
import { TimelinePanel } from './timeline-panel'
import { CopilotPanel } from './copilot-panel'
import { InspectorPanel } from './inspector-panel'
import { ExportDialog, ProjectsDialog } from './dialogs'
import { ResizeHandle } from './ui-kit'
import { SettingsDialog } from './settings-dialog'
import { AutoEditDialog } from './autoedit-dialog'

function useShortcuts() {
  const ed = useEditor()
  const pc = usePlaybackControls()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.matches('input, textarea, select, [contenteditable="true"]')) return
      if (ed.dialog) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      const step = 1 / ed.fps
      if (e.code === 'Space') {
        e.preventDefault()
        pc.toggle()
      } else if (mod && k === 'z') {
        e.preventDefault()
        e.shiftKey ? ed.redo() : ed.undo()
      } else if (mod && k === 'y') {
        e.preventDefault()
        ed.redo()
      } else if (mod && k === 's') {
        e.preventDefault()
        ed.save()
      } else if (mod && k === 'd') {
        e.preventDefault()
        ed.duplicateSelected()
      } else if (mod && k === 'a') {
        e.preventDefault()
        ed.setSelection(ed.clips.map((c) => c.id))
      } else if (!mod && k === 's') ed.splitAt(pc.getT())
      else if (!mod && k === 'm') ed.addMarker(pc.getT(), `Marcador ${ed.markers.length + 1}`)
      else if (!mod && k === 'n') ed.set({ snapping: !ed.snapping })
      else if (k === 'delete' || k === 'backspace') {
        if (ed.selection.length) {
          e.preventDefault()
          ed.deleteSelected()
        }
      } else if (k === 'arrowleft') {
        e.preventDefault()
        pc.setT(pc.getT() - step * (e.shiftKey ? 10 : 1))
      } else if (k === 'arrowright') {
        e.preventDefault()
        pc.setT(pc.getT() + step * (e.shiftKey ? 10 : 1))
      } else if (k === 'home') pc.setT(0)
      else if (k === 'end') pc.setT(ed.duration)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ed, pc])
}

export function AppShell() {
  const ed = useEditor()
  useShortcuts()

  const libW = ed.libOpen ? ed.libW : 40

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background text-foreground">
      <TopBar />
      <main className="flex min-h-0 flex-1">
        <aside style={{ width: libW }} className="shrink-0 overflow-hidden" aria-label="Biblioteca">
          <LibraryPanel />
        </aside>
        {ed.libOpen && <ResizeHandle axis="x" value={ed.libW} min={240} max={520} onChange={(v) => ed.set({ libW: v })} onDoubleClick={() => ed.set({ libW: 300 })} label="Redimensionar biblioteca" />}

        <div className={cn('flex min-h-0 min-w-0 flex-1', ed.portrait ? 'flex-row' : 'flex-col')}>
          {ed.portrait ? (
            <>
              <div style={{ width: ed.monWPortrait }} className="min-w-0 shrink-0 overflow-hidden">
                <MonitorPanel />
              </div>
              <ResizeHandle axis="x" value={ed.monWPortrait} min={320} max={720} onChange={(v) => ed.set({ monWPortrait: v })} label="Redimensionar monitor" />
              <div className="min-w-0 flex-1 overflow-hidden">
                <TimelinePanel />
              </div>
            </>
          ) : (
            <>
              <div className="min-h-0 flex-1 overflow-hidden">
                <MonitorPanel />
              </div>
              <ResizeHandle axis="y" value={ed.tlH} invert min={180} max={620} onChange={(v) => ed.set({ tlH: v })} onDoubleClick={() => ed.set({ tlH: 300 })} label="Redimensionar timeline" />
              <div style={{ height: ed.tlH }} className="shrink-0 overflow-hidden">
                <TimelinePanel />
              </div>
            </>
          )}
        </div>

        {ed.copOpen && (
          <>
            <ResizeHandle axis="x" invert value={ed.copW} min={300} max={560} onChange={(v) => ed.set({ copW: v })} onDoubleClick={() => ed.set({ copW: 380 })} label="Redimensionar copiloto" />
            <aside style={{ width: ed.copW }} className="@container shrink-0 overflow-hidden" aria-label="Copiloto">
              <CopilotPanel />
            </aside>
          </>
        )}
        {ed.inspOpen && (
          <>
            <ResizeHandle axis="x" invert value={ed.inspW} min={260} max={460} onChange={(v) => ed.set({ inspW: v })} onDoubleClick={() => ed.set({ inspW: 300 })} label="Redimensionar ajustes" />
            <aside style={{ width: ed.inspW }} className="shrink-0 overflow-hidden" aria-label="Ajustes">
              <InspectorPanel />
            </aside>
          </>
        )}
      </main>

      {ed.dialog === 'export' && <ExportDialog />}
      {ed.dialog === 'settings' && <SettingsDialog />}
      {ed.dialog === 'projects' && <ProjectsDialog />}
      {ed.dialog === 'autoedit' && <AutoEditDialog />}
    </div>
  )
}
