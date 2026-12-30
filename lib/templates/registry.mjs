import fs from 'node:fs/promises'
import path from 'node:path'

const root = () => path.join(process.cwd(), 'templates')
const ID = /^[a-z0-9][a-z0-9-]{1,60}$/
const HIDDEN_DEFAULT_IDS = new Set([
  'bar-chart', 'callout', 'caption', 'comparison', 'cta-banner', 'highlight-ring',
  'kinetic-caption', 'list-card', 'lower-third', 'particle-burst', 'progress-bar',
  'stat-counter', 'title-card', 'transition-dip', 'transition-flash', 'transition-whip',
])

export async function listTemplates(query = '') {
  const q = String(query).toLowerCase().trim()
  const out = []
  for (const entry of await fs.readdir(root(), {withFileTypes: true}).catch(() => [])) {
    if (!entry.isDirectory()) continue
    try {
      const meta = JSON.parse(await fs.readFile(path.join(root(), entry.name, 'template.json'), 'utf8'))
      if (HIDDEN_DEFAULT_IDS.has(meta.id)) continue
      const haystack = `${meta.id} ${meta.name} ${meta.category} ${meta.description}`.toLowerCase()
      if (!q || haystack.includes(q)) out.push({id: meta.id, name: meta.name, category: meta.category, description: meta.description, defaultDuration: meta.defaultDuration, params: meta.params})
    } catch {/* modelo malformado é ignorado */}
  }
  return out.sort((a, b) => a.id.localeCompare(b.id))
}

export async function readTemplate(id) {
  if (!ID.test(id ?? '')) throw new Error('ID de modelo inválido.')
  const dir = path.join(root(), id)
  const meta = JSON.parse(await fs.readFile(path.join(dir, 'template.json'), 'utf8'))
  const code = await fs.readFile(path.join(dir, 'composition.js'), 'utf8')
  return {...meta, code}
}
