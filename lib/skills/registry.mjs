import fs from 'node:fs/promises'
import {existsSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFile} from 'node:child_process'

export class SkillError extends Error {
  constructor(message, status = 400) {super(message);this.status = status}
}

const NAME = /^[a-z0-9][a-z0-9-]{1,62}$/
const TEXT_EXT = new Set(['.md', '.txt', '.json', '.yaml', '.yml', '.py', '.js', '.mjs', '.ts', '.sh', '.csv', '.html', '.css', '.srt', '.vtt', '.toml', ''])
const RUNNERS = {'.py': 'python3', '.js': 'node', '.mjs': 'node', '.sh': 'bash'}
const MAX_FILE = 120_000
const MAX_FILES = 300

export const bundledDir = () => path.join(process.cwd(), 'skills')

export async function dataDir() {
  const preferred = process.env.EDITUP_DATA_DIR || path.join(process.cwd(), '.editup')
  try {
    await fs.mkdir(preferred, {recursive: true})
    await fs.access(preferred, 2)
    return preferred
  } catch {
    const fallback = path.join(os.tmpdir(), 'editup-data')
    await fs.mkdir(fallback, {recursive: true})
    return fallback
  }
}
const installedDir = async () => {
  const dir = path.join(await dataDir(), 'skills')
  await fs.mkdir(dir, {recursive: true})
  return dir
}
const stateFile = async () => path.join(await dataDir(), 'skills-state.json')

async function readState() {
  try {return JSON.parse(await fs.readFile(await stateFile(), 'utf8'))} catch {return {enabled: {}}}
}
async function writeState(state) {
  await fs.writeFile(await stateFile(), JSON.stringify(state, null, 2))
}

export function parseFrontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) return {}
  const out = {}
  const lines = match[1].split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!m) continue
    const [, key, raw] = m
    if (/^[>|][+-]?$/.test(raw.trim())) {
      const parts = []
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim())
      out[key] = parts.join(' ')
    } else if (raw === '') {
      const nested = {}
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
        const n = lines[++i].trim().match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
        if (n) nested[n[1]] = n[2].replace(/^["']|["']$/g, '')
      }
      out[key] = nested
    } else out[key] = raw.replace(/^["']|["']$/g, '')
  }
  return out
}

async function listFiles(root) {
  const files = []
  const walk = async (dir, depth) => {
    if (depth > 6 || files.length >= MAX_FILES) return
    for (const entry of await fs.readdir(dir, {withFileTypes: true})) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.isSymbolicLink()) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full, depth + 1)
      else if (entry.isFile()) files.push(path.relative(root, full).split(path.sep).join('/'))
    }
  }
  await walk(root, 0)
  return files.sort()
}

async function describe(dir, source, state) {
  let raw
  try {raw = await fs.readFile(path.join(dir, 'SKILL.md'), 'utf8')} catch {return null}
  const meta = parseFrontmatter(raw)
  const name = path.basename(dir)
  const files = await listFiles(dir)
  return {
    name, title: meta.name ?? name, description: String(meta.description ?? '').slice(0, 1200), source,
    version: meta.metadata?.version ?? meta.version ?? null, license: meta.license ?? null,
    enabled: state.enabled[name] ?? source === 'bundled', files,
    scripts: files.filter(f => RUNNERS[path.extname(f)] && !f.startsWith('node_modules/')),
  }
}

export async function listSkills() {
  const state = await readState()
  const found = []
  for (const [root, source] of [[bundledDir(), 'bundled'], [await installedDir(), 'installed']]) {
    if (!existsSync(root)) continue
    for (const entry of await fs.readdir(root, {withFileTypes: true})) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const skill = await describe(path.join(root, entry.name), source, state)
      if (skill) found.push(skill)
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name))
}

async function locate(name) {
  if (!NAME.test(name ?? '')) throw new SkillError('Nome de skill inválido.')
  for (const [root, source] of [[await installedDir(), 'installed'], [bundledDir(), 'bundled']]) {
    const dir = path.join(root, name)
    if (existsSync(path.join(dir, 'SKILL.md'))) return {dir, source}
  }
  throw new SkillError(`Skill "${name}" não encontrada.`, 404)
}

async function activeSkill(name) {
  const located = await locate(name)
  const state = await readState()
  const enabled = state.enabled[name] ?? located.source === 'bundled'
  if (!enabled) throw new SkillError(`A skill "${name}" está desativada. Peça ao usuário para ativá-la no painel de skills.`, 403)
  return located
}

async function safePath(dir, relative) {
  if (typeof relative !== 'string' || !relative || relative.includes('\0')) throw new SkillError('Caminho inválido.')
  const resolved = path.resolve(dir, relative)
  const real = await fs.realpath(resolved).catch(() => null)
  const rootReal = await fs.realpath(dir)
  if (!real || (real !== rootReal && !real.startsWith(rootReal + path.sep))) throw new SkillError('O arquivo precisa estar dentro da pasta da skill.', 403)
  return real
}

export async function readSkill(name) {
  const {dir} = await activeSkill(name)
  const text = await fs.readFile(path.join(dir, 'SKILL.md'), 'utf8')
  const files = await listFiles(dir)
  return {name, content: text.slice(0, MAX_FILE), truncated: text.length > MAX_FILE, files}
}

export async function readSkillFile(name, relative) {
  const {dir} = await activeSkill(name)
  const full = await safePath(dir, relative)
  if (!TEXT_EXT.has(path.extname(full).toLowerCase())) throw new SkillError('Apenas arquivos de texto podem ser lidos.')
  const stat = await fs.stat(full)
  if (!stat.isFile()) throw new SkillError('Não é um arquivo.')
  const text = await fs.readFile(full, 'utf8')
  return {path: relative, content: text.slice(0, MAX_FILE), truncated: text.length > MAX_FILE}
}

export async function setSkillEnabled(name, enabled) {
  await locate(name)
  const state = await readState()
  state.enabled[name] = Boolean(enabled)
  await writeState(state)
}

export async function removeSkill(name) {
  const located = await locate(name)
  if (located.source === 'bundled') throw new SkillError('Skills incluídas no projeto não podem ser removidas; desative-as.', 403)
  await fs.rm(located.dir, {recursive: true, force: true})
  const state = await readState()
  delete state.enabled[name]
  await writeState(state)
}

function run(file, args, options) {
  return new Promise(resolve => {
    execFile(file, args, {...options, maxBuffer: 256_000, killSignal: 'SIGKILL'}, (error, stdout, stderr) => {
      resolve({code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, timedOut: Boolean(error?.killed), stdout: String(stdout), stderr: String(stderr), spawnError: error?.code === 'ENOENT'})
    })
  })
}

export async function installFromGit(url, {subdir} = {}) {
  let parsed
  try {parsed = new URL(url)} catch {throw new SkillError('URL inválida.')}
  if (parsed.protocol !== 'https:' || !['github.com', 'gitlab.com', 'codeberg.org'].includes(parsed.hostname)) {
    throw new SkillError('Por segurança só são aceitos repositórios https de github.com, gitlab.com ou codeberg.org.')
  }
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'editup-skill-'))
  try {
    const clone = await run('git', ['clone', '--depth', '1', '--single-branch', '--no-tags', '--', url, path.join(tmp, 'repo')], {timeout: 90_000, env: {PATH: process.env.PATH, GIT_TERMINAL_PROMPT: '0', HOME: tmp}})
    if (clone.code !== 0) throw new SkillError(`Falha ao clonar: ${clone.stderr.split('\n').filter(Boolean).pop() ?? 'erro desconhecido'}`)
    const repo = path.join(tmp, 'repo')
    const candidates = subdir ? [path.join(repo, subdir)] : [repo, ...(await fs.readdir(repo, {withFileTypes: true})).filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => path.join(repo, e.name))]
    const source = candidates.find(dir => dir.startsWith(repo) && existsSync(path.join(dir, 'SKILL.md')))
    if (!source) throw new SkillError('Nenhum SKILL.md encontrado na raiz nem em subpastas de primeiro nível. Informe a subpasta.')
    return await installDirectory(source)
  } finally {
    await fs.rm(tmp, {recursive: true, force: true})
  }
}

async function installDirectory(source) {
  const meta = parseFrontmatter(await fs.readFile(path.join(source, 'SKILL.md'), 'utf8'))
  const raw = String(meta.name ?? path.basename(source)).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
  if (!NAME.test(raw)) throw new SkillError('SKILL.md precisa de um "name" válido (letras minúsculas, números e hífens).')
  if (existsSync(path.join(bundledDir(), raw))) throw new SkillError(`Já existe uma skill incluída chamada "${raw}".`)
  const target = path.join(await installedDir(), raw)
  await fs.rm(target, {recursive: true, force: true})
  let total = 0
  const copy = async (from, to, depth) => {
    if (depth > 6) return
    await fs.mkdir(to, {recursive: true})
    for (const entry of await fs.readdir(from, {withFileTypes: true})) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.isSymbolicLink()) continue
      const a = path.join(from, entry.name)
      const b = path.join(to, entry.name)
      if (entry.isDirectory()) await copy(a, b, depth + 1)
      else if (entry.isFile()) {
        const stat = await fs.stat(a)
        total += stat.size
        if (total > 25_000_000) throw new SkillError('A skill passa de 25 MB.')
        await fs.copyFile(a, b)
      }
    }
  }
  await copy(source, target, 0)
  const state = await readState()
  state.enabled[raw] = false
  await writeState(state)
  return raw
}

export async function installFromFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > MAX_FILES) throw new SkillError('Envie entre 1 e 300 arquivos.')
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'editup-skill-'))
  try {
    let total = 0
    for (const file of files) {
      if (typeof file?.path !== 'string' || typeof file?.content !== 'string') throw new SkillError('Arquivo inválido.')
      const clean = path.posix.normalize(file.path.replace(/\\/g, '/')).replace(/^\/+/, '')
      if (!clean || clean.startsWith('..') || clean.split('/').some(part => part === '..' || part === '.git')) throw new SkillError(`Caminho não permitido: ${file.path}`)
      total += file.content.length
      if (total > 6_000_000) throw new SkillError('Pacote grande demais.')
      const full = path.join(tmp, clean)
      await fs.mkdir(path.dirname(full), {recursive: true})
      await fs.writeFile(full, file.content)
    }
    const roots = [tmp, ...(await fs.readdir(tmp, {withFileTypes: true})).filter(e => e.isDirectory()).map(e => path.join(tmp, e.name))]
    const source = roots.find(dir => existsSync(path.join(dir, 'SKILL.md')))
    if (!source) throw new SkillError('Nenhum SKILL.md encontrado no pacote.')
    return await installDirectory(source)
  } finally {
    await fs.rm(tmp, {recursive: true, force: true})
  }
}

export async function runSkillScript(name, script, args = []) {
  const {dir} = await activeSkill(name)
  const ext = path.extname(String(script)).toLowerCase()
  const runner = RUNNERS[ext]
  if (!runner) throw new SkillError(`Só é possível executar ${Object.keys(RUNNERS).join(', ')}.`)
  if (!Array.isArray(args) || args.length > 20 || args.some(a => typeof a !== 'string' || a.length > 500 || a.includes('\0'))) throw new SkillError('Argumentos inválidos.')
  const file = await safePath(dir, script)
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'editup-run-'))
  const started = Date.now()
  try {
    const result = await run(runner, [file, ...args], {
      cwd: work, timeout: 60_000,
      env: {PATH: process.env.PATH, HOME: work, TMPDIR: work, SKILL_DIR: dir, EDITUP_WORKDIR: work, LANG: 'C.UTF-8'},
    })
    if (result.spawnError) throw new SkillError(`O interpretador "${runner}" não está disponível neste servidor.`, 501)
    const outputs = []
    for (const rel of (await listFiles(work)).slice(0, 20)) {
      const full = path.join(work, rel)
      const stat = await fs.stat(full)
      const entry = {path: rel, bytes: stat.size}
      if (TEXT_EXT.has(path.extname(rel).toLowerCase()) && stat.size <= 20_000) entry.content = await fs.readFile(full, 'utf8')
      outputs.push(entry)
    }
    return {
      exitCode: result.code, timedOut: result.timedOut, durationMs: Date.now() - started,
      stdout: result.stdout.slice(-12_000), stderr: result.stderr.slice(-6_000), outputs,
    }
  } finally {
    await fs.rm(work, {recursive: true, force: true})
  }
}
