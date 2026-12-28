import {listTemplates, readTemplate} from '../../../../lib/templates/registry.mjs'
import {SOUNDS, MUSIC} from '../../../../lib/autoedit/sfx-library.mjs'
import {STYLE_LIST, FEATURES} from '../../../../lib/autoedit/styles.mjs'

export const runtime = 'nodejs'

export async function GET() {
  const summaries = await listTemplates()
  const templates = []
  for (const summary of summaries) {
    try {
      const {code} = await readTemplate(summary.id)
      templates.push({...summary, code})
    } catch {/* modelo ilegível não entra no AutoEdit */}
  }
  return Response.json(
    {
      templates,
      sounds: SOUNDS.map(({id, label, kind, duration}) => ({id, label, kind, duration})),
      music: MUSIC.map(({id, label, mood}) => ({id, label, mood})),
      styles: STYLE_LIST.map(({id, label, hint}) => ({id, label, hint})),
      features: FEATURES,
    },
    {headers: {'Cache-Control': 'private, max-age=300'}},
  )
}
