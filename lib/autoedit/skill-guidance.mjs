import {readSkill} from '../skills/registry.mjs'

export async function skillGuidance(names) {
  const documents = await Promise.all(names.map(name => readSkill(name)))
  return documents.map(document => document.content).join('\n\n')
}
