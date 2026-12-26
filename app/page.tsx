import { EditorProvider } from '@/lib/editup/store'
import { AppShell } from '@/components/editup/app-shell'

export default function Page() {
  return (
    <EditorProvider>
      <AppShell />
    </EditorProvider>
  )
}
