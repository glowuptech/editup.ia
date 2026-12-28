import {z} from 'zod'
import {listSkills, setSkillEnabled, removeSkill, installFromGit, installFromFiles, SkillError} from '../../../lib/skills/registry.mjs'

export const runtime = 'nodejs'
export const maxDuration = 120

const reply = (data, status = 200) => Response.json(data, {status, headers: {'Cache-Control': 'private, no-store'}})
const name = z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/)
const action = z.discriminatedUnion('action', [
  z.object({action: z.literal('enable'), name, enabled: z.boolean()}).strict(),
  z.object({action: z.literal('remove'), name}).strict(),
  z.object({action: z.literal('install-git'), url: z.string().url().max(300), subdir: z.string().max(120).optional()}).strict(),
  z.object({action: z.literal('install-files'), files: z.array(z.object({path: z.string().max(300), content: z.string().max(2_000_000)}).strict()).min(1).max(300)}).strict(),
])

export async function GET() {
  try {
    return reply({skills: await listSkills()})
  } catch {
    return reply({error: 'Não foi possível listar as skills.'}, 500)
  }
}

export async function POST(request) {
  const parsed = action.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return reply({error: 'Requisição inválida.'}, 400)
  try {
    const input = parsed.data
    if (input.action === 'enable') await setSkillEnabled(input.name, input.enabled)
    else if (input.action === 'remove') await removeSkill(input.name)
    else if (input.action === 'install-git') await installFromGit(input.url, {subdir: input.subdir})
    else await installFromFiles(input.files)
    return reply({skills: await listSkills()})
  } catch (error) {
    if (error instanceof SkillError) return reply({error: error.message}, error.status)
    return reply({error: 'Falha ao processar a skill.'}, 500)
  }
}
