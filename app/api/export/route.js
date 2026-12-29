import {renderCuts} from '../../../lib/export.mjs'
import {renderStudioWithRemotion} from '../../../lib/editup/remotion-export.mjs'
import {guardRequest, json} from '../../../lib/openai/route.mjs'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function POST(request) {
  const blocked = guardRequest(request, {bucket: 'editup-export', limit: 3})
  if (blocked) return blocked
  try {
    const max = Number(process.env.EDITUP_MAX_UPLOAD_BYTES || process.env.FRAMEFLOW_MAX_UPLOAD_BYTES || 150 * 1024 * 1024)
    const length = Number(request.headers.get('content-length') || 0)
    if (length > max + 1_048_576) return json({error: 'Upload acima do limite local.'}, 413)
    const data = await request.formData()
    const output = data.get('engine') === 'remotion'
      ? await renderStudioWithRemotion(data)
      : await (() => {
          const project = JSON.parse(String(data.get('project') || 'null'))
          const files = new Map()
          for (const [key, value] of data.entries()) if (typeof value !== 'string') files.set(key, value)
          return renderCuts(project, files)
        })()
    return new Response(new Uint8Array(output), {headers: {'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename="editup-edicao.mp4"', 'Cache-Control': 'no-store'}})
  } catch (error) {
    const detail = String(error?.message ?? '')
    console.error('Export failure:', detail.split('\n')[0].slice(0, 240))
    const status = error?.name === 'ZodError' ? 400 : 500
    const message = error?.code === 'ENOENT'
      ? 'O motor de renderização não encontrou uma dependência necessária.'
      : detail.split('\n')[0].slice(0, 240) || 'Falha ao renderizar o vídeo.'
    return json({error: message}, status)
  }
}
