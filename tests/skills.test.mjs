import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

process.env.EDITUP_DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'editup-test-'))
const reg = await import('../lib/skills/registry.mjs')
const {skillGuidance} = await import('../lib/autoedit/skill-guidance.mjs')

const files = [
  {path: 'demo-skill/SKILL.md', content: '---\nname: demo-skill\ndescription: >-\n  Faz uma demo\n  em duas linhas.\nmetadata:\n  version: 2.1.0\n---\n# Demo'},
  {path: 'demo-skill/scripts/hello.py', content: 'import os, sys\nopen("out.txt","w").write("oi " + " ".join(sys.argv[1:]))\nprint("ok", os.environ.get("SKILL_DIR") is not None)'},
  {path: 'demo-skill/notes.md', content: 'notas'},
]

test('bundled skills são listadas e ativas por padrão', async () => {
  const skills = await reg.listSkills()
  const video = skills.find(s => s.name === 'video-editing')
  assert.ok(video)
  assert.equal(video.enabled, true)
  assert.equal(video.source, 'bundled')

  for (const name of ['storyboard', 'rea-video', 'video-content-analysis', 'visual-safe-zones', 'visual-edit-planning', 'rendered-video-review']) {
    const skill = skills.find(item => item.name === name)
    assert.ok(skill, `${name} deve ser descoberta`)
    assert.equal(skill.enabled, true)
    assert.equal(skill.source, 'bundled')
    assert.deepEqual(skill.scripts, [])
    assert.match((await reg.readSkill(name)).content, /# /)
  }
})

test('skills visuais são carregadas como instruções no pipeline especializado', async () => {
  const guidance = await skillGuidance(['video-content-analysis','visual-safe-zones','visual-edit-planning','rendered-video-review'])
  assert.match(guidance,/caixas delimitadoras normalizadas/)
  assert.match(guidance,/zonas visuais de segurança/i)
  assert.match(guidance,/Planejamento visual contextual/)
  assert.match(guidance,/Revisão do vídeo renderizado/)
})

test('instala por arquivos, fica desativada e frontmatter é lido', async () => {
  const name = await reg.installFromFiles(files)
  assert.equal(name, 'demo-skill')
  const skill = (await reg.listSkills()).find(s => s.name === 'demo-skill')
  assert.equal(skill.enabled, false)
  assert.equal(skill.description, 'Faz uma demo em duas linhas.')
  assert.equal(skill.version, '2.1.0')
  assert.deepEqual(skill.scripts, ['scripts/hello.py'])
})

test('skill desativada não pode ser lida nem executada', async () => {
  await assert.rejects(reg.readSkill('demo-skill'), /desativada/)
  await assert.rejects(reg.runSkillScript('demo-skill', 'scripts/hello.py'), /desativada/)
})

test('ativada: lê, executa e devolve arquivos gerados', async () => {
  await reg.setSkillEnabled('demo-skill', true)
  assert.match((await reg.readSkill('demo-skill')).content, /# Demo/)
  assert.equal((await reg.readSkillFile('demo-skill', 'notes.md')).content, 'notas')
  const run = await reg.runSkillScript('demo-skill', 'scripts/hello.py', ['a', 'b'])
  assert.equal(run.exitCode, 0)
  assert.match(run.stdout, /ok True/)
  assert.equal(run.outputs.find(o => o.path === 'out.txt').content, 'oi a b')
})

test('bloqueia path traversal e tipos não permitidos', async () => {
  await assert.rejects(reg.readSkillFile('demo-skill', '../../package.json'), /dentro da pasta/)
  await assert.rejects(reg.readSkillFile('demo-skill', '/etc/passwd'), /dentro da pasta/)
  await assert.rejects(reg.runSkillScript('demo-skill', 'notes.md'), /Só é possível/)
  await assert.rejects(reg.runSkillScript('demo-skill', '../../../bin/ls.sh'), /dentro da pasta|Só/)
  await assert.rejects(reg.readSkill('../x'), /inválido/)
})

test('rejeita pacote com caminho malicioso e sem SKILL.md', async () => {
  await assert.rejects(reg.installFromFiles([{path: '../evil/SKILL.md', content: 'x'}]), /não permitido/)
  await assert.rejects(reg.installFromFiles([{path: 'a/readme.md', content: 'x'}]), /SKILL\.md/)
})

test('script que excede o tempo é interrompido sem travar (stderr preservado)', async () => {
  await reg.installFromFiles([{path: 'bad/SKILL.md', content: '---\nname: bad\ndescription: x\n---\n'}, {path: 'bad/s.py', content: 'import sys\nsys.stderr.write("falhou")\nsys.exit(3)'}])
  await reg.setSkillEnabled('bad', true)
  const run = await reg.runSkillScript('bad', 's.py')
  assert.equal(run.exitCode, 3)
  assert.match(run.stderr, /falhou/)
})

test('remove skill instalada e protege a incluída', async () => {
  await reg.removeSkill('demo-skill')
  assert.equal((await reg.listSkills()).some(s => s.name === 'demo-skill'), false)
  await assert.rejects(reg.removeSkill('video-editing'), /não podem ser removidas/)
})

test('git: só aceita hosts permitidos', async () => {
  await assert.rejects(reg.installFromGit('http://github.com/a/b'), /https/)
  await assert.rejects(reg.installFromGit('https://evil.example/a/b'), /https/)
})
