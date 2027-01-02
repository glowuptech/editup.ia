import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'

// This is an in-process dispatcher for vetted application code, NOT an OS sandbox.
// Never construct skill definitions from prompts, imported SKILL.md files, or user code.
const ID = /^[a-z0-9][a-z0-9.-]{0,95}$/
const FILE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i
const VERSION = /^[A-Za-z0-9][A-Za-z0-9.+-]{0,63}$/
const MAX_JSON = 1_000_000
const MAX_TIMEOUT = 24 * 60 * 60 * 1000
const safeFile = name => typeof name === 'string' && FILE.test(name) && !name.endsWith('.') && !RESERVED.test(name)
const safeToken = name => typeof name === 'string' && ID.test(name) && !name.endsWith('.') && !RESERVED.test(name)

export class SkillRuntimeError extends Error {
  constructor(code, message) { super(message); this.name = 'SkillRuntimeError'; this.code = code }
}
function assert(ok, code, message) { if (!ok) throw new SkillRuntimeError(code, message) }
function integer(value, min, max, name) {
  assert(Number.isSafeInteger(value) && value >= min && value <= max, 'INVALID_CONFIG', `Invalid ${name}`)
  return value
}
function cleanJson(value, label) {
  const visited = new Set()
  let nodes = 0, size = 0
  const walk = (v, depth) => {
    assert(++nodes <= 100_000 && depth <= 64, 'INVALID_JSON', `${label} exceeds JSON complexity limit`)
    if (v === null || typeof v === 'boolean') return v
    if (typeof v === 'number') {
      assert(Number.isFinite(v), 'INVALID_JSON', `${label} contains a non-finite number`); return v
    }
    if (typeof v === 'string') {
      size += Buffer.byteLength(v); assert(size <= MAX_JSON, 'INVALID_JSON', `${label} exceeds JSON size limit`)
      return v
    }
    assert(v && typeof v === 'object' && !visited.has(v), 'INVALID_JSON', `${label} must be acyclic JSON`)
    visited.add(v)
    let out
    if (Array.isArray(v)) {
      assert(v.length <= 100_000 && Object.keys(v).length === v.length, 'INVALID_JSON', `${label} contains irregular array`)
      out = Array.from({length: v.length}, (_, i) => {
        const desc = Object.getOwnPropertyDescriptor(v, String(i))
        assert(desc && 'value' in desc, 'INVALID_JSON', `${label} contains a sparse/accessor array`)
        return walk(desc.value, depth + 1)
      })
    } else {
      assert(Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null, 'INVALID_JSON', `${label} must contain plain records`)
      out = {}
      for (const key of Reflect.ownKeys(v)) {
        assert(typeof key === 'string' && !['__proto__', 'constructor', 'prototype'].includes(key), 'INVALID_JSON', `${label} contains a forbidden key`)
        const desc = Object.getOwnPropertyDescriptor(v, key)
        assert(desc.enumerable && 'value' in desc, 'INVALID_JSON', `${label} contains a non-JSON property`)
        size += Buffer.byteLength(key); assert(size <= MAX_JSON, 'INVALID_JSON', `${label} exceeds JSON size limit`)
        out[key] = walk(desc.value, depth + 1)
      }
    }
    visited.delete(v)
    return out
  }
  const result = walk(value, 0)
  assert(Buffer.byteLength(JSON.stringify(result)) <= MAX_JSON, 'INVALID_JSON', `${label} exceeds JSON size limit`)
  return result
}
function normalize(validator, value, label) {
  try { return cleanJson(validator(cleanJson(value, label)), label) }
  catch (error) {
    throw new SkillRuntimeError(label === 'input' ? 'INVALID_INPUT' : 'INVALID_OUTPUT', `Skill ${label} failed validation: ${error instanceof SkillRuntimeError ? error.message : 'contract rejected'}`)
  }
}
async function checkDirectory(dir) {
  const stat = await fs.lstat(dir)
  assert(stat.isDirectory() && !stat.isSymbolicLink(), 'UNSAFE_PATH', 'Runtime directory must not be a symbolic link')
  return fs.realpath(dir)
}
async function ensureDirectory(dir) {
  try { await fs.mkdir(dir) } catch (error) { if (error.code !== 'EEXIST') throw error }
  await checkDirectory(dir)
}
async function checkContainedDirectory(dir, expected) {
  assert(await checkDirectory(dir) === expected, 'UNSAFE_PATH', 'Runtime directory changed')
}
async function checkedFileHandle(file) {
  const before = await fs.lstat(file)
  assert(before.isFile() && !before.isSymbolicLink() && before.nlink === 1, 'UNSAFE_PATH', 'Artifact source must be a regular, non-linked file')
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
  try {
    const after = await handle.stat()
    assert(after.isFile() && after.nlink === 1 && after.ino === before.ino && after.dev === before.dev, 'UNSAFE_PATH', 'Artifact source changed before opening')
    return handle
  } catch (error) {
    await handle.close()
    throw error
  }
}
async function syncDirectory(dir) {
  if (process.platform === 'win32') return // Windows does not expose directory fsync through Node.
  let handle
  try { handle = await fs.open(dir, 'r'); await handle.sync() }
  catch (error) { if (!['EINVAL', 'ENOTSUP', 'EBADF'].includes(error.code)) throw error }
  finally { await handle?.close() }
}
async function writeReceipt(dir, receipt) {
  const tmp = path.join(dir, 'receipt.tmp')
  const target = path.join(dir, 'receipt.json')
  const fh = await fs.open(tmp, 'wx', 0o600)
  try { await fh.writeFile(JSON.stringify(receipt, null, 2)); await fh.sync() }
  finally { await fh.close() }
  await fs.rename(tmp, target)
  await syncDirectory(dir)
}
function errorReceipt(error) {
  // Avoid exposing credentials, local paths, or arbitrary provider output to the caller.
  if (error instanceof SkillRuntimeError) return {code: error.code, message: error.message}
  return {code: 'SKILL_FAILED', message: 'Trusted skill failed; inspect local adapter diagnostics.'}
}

export function createSkillRuntime({
  root,
  skills = [],
  capabilities = [],
  defaultTimeoutMs = 120_000,
  maxArtifactBytes = 2 * 1024 ** 3,
  maxTotalArtifactBytes = 4 * 1024 ** 3,
  maxArtifacts = 32,
} = {}) {
  assert(typeof root === 'string' && path.isAbsolute(root), 'INVALID_CONFIG', 'An absolute runtime root is required')
  integer(defaultTimeoutMs, 1, MAX_TIMEOUT, 'defaultTimeoutMs')
  integer(maxArtifactBytes, 1, Number.MAX_SAFE_INTEGER, 'maxArtifactBytes')
  integer(maxTotalArtifactBytes, 1, Number.MAX_SAFE_INTEGER, 'maxTotalArtifactBytes')
  integer(maxArtifacts, 1, 256, 'maxArtifacts')
  assert(Array.isArray(capabilities) && capabilities.every(safeToken), 'INVALID_CONFIG', 'Invalid capability names')
  assert(Array.isArray(skills), 'INVALID_CONFIG', 'Trusted skill definitions must be an array')
  const allowed = new Set(capabilities)
  const registry = new Map()
  for (const skill of skills) {
    assert(skill && safeToken(skill.id) && typeof skill.version === 'string' && VERSION.test(skill.version), 'INVALID_CONFIG', 'Invalid skill ID or version')
    assert(!registry.has(skill.id), 'INVALID_CONFIG', 'Duplicate skill ID')
    assert(Array.isArray(skill.requiredCapabilities) && skill.requiredCapabilities.every(safeToken), 'INVALID_CONFIG', 'Invalid skill capabilities')
    assert(['validateInput', 'validateOutput', 'execute'].every(k => typeof skill[k] === 'function'), 'INVALID_CONFIG', 'Skill needs input/output validators and execute')
    registry.set(skill.id, Object.freeze({
      id: skill.id, version: skill.version, requiredCapabilities: Object.freeze([...new Set(skill.requiredCapabilities)]),
      validateInput: skill.validateInput, validateOutput: skill.validateOutput, execute: skill.execute,
    }))
  }
  async function getRoot() {
    await fs.mkdir(root, {recursive: true})
    const canonicalRoot = await checkDirectory(root)
    const runsDir = path.join(canonicalRoot, 'runs')
    await ensureDirectory(runsDir)
    await checkContainedDirectory(runsDir, runsDir)
    return {canonicalRoot, runsDir}
  }
  function listSkills() {
    return [...registry.values()].map(skill => ({
      id: skill.id, version: skill.version, requiredCapabilities: [...skill.requiredCapabilities],
      available: skill.requiredCapabilities.every(capability => allowed.has(capability)),
    }))
  }
  async function readReceipt(runId) {
    assert(safeToken(runId), 'INVALID_RUN_ID', 'Invalid run ID')
    const {runsDir} = await getRoot()
    const runDir = path.join(runsDir, runId)
    await checkContainedDirectory(runDir, runDir)
    const handle = await checkedFileHandle(path.join(runDir, 'receipt.json'))
    try {
      const stat = await handle.stat()
      assert(stat.size <= 2 * MAX_JSON, 'INVALID_RECEIPT', 'Receipt exceeds size limit')
      return JSON.parse(await handle.readFile('utf8'))
    } finally { await handle.close() }
  }
  async function run({skillId, input, runId = randomUUID(), signal, timeoutMs = defaultTimeoutMs} = {}) {
    assert(safeToken(runId), 'INVALID_RUN_ID', 'Invalid run ID')
    assert(typeof skillId === 'string' && registry.has(skillId), 'UNKNOWN_SKILL', 'Skill is not registered')
    const skill = registry.get(skillId)
    assert(skill.requiredCapabilities.every(capability => allowed.has(capability)), 'CAPABILITY_DENIED', 'Skill capability is not allowed')
    integer(timeoutMs, 1, MAX_TIMEOUT, 'timeoutMs')
    assert(signal === undefined || signal instanceof AbortSignal, 'INVALID_CONFIG', 'Invalid abort signal')
    // Call/authorization/schema errors occur before creating a run. A run receipt records execution outcomes.
    const normalizedInput = normalize(skill.validateInput, input, 'input')
    const {runsDir} = await getRoot()
    const runDir = path.join(runsDir, runId)
    try { await fs.mkdir(runDir, {mode: 0o700}) }
    catch (error) { if (error.code === 'EEXIST') throw new SkillRuntimeError('RUN_EXISTS', 'Run ID already exists'); throw error }
    await checkContainedDirectory(runDir, runDir)
    const artifactDirectory = path.join(runDir, 'staging')
    const published = path.join(runDir, 'artifacts')
    await fs.mkdir(artifactDirectory, {mode: 0o700})
    await fs.mkdir(published, {mode: 0o700})
    await syncDirectory(runsDir)
    const controller = new AbortController()
    const artifacts = []
    const names = new Set()
    const pending = new Set()
    let active = true, committedBytes = 0, pendingBytes = 0, stop = null, execution
    let timer
    const startedAt = new Date().toISOString()
    const failWhenClosed = () => assert(active && !controller.signal.aborted, 'RUN_CLOSED', 'Skill run is closed')
    const allocate = (name, mediaType) => {
      failWhenClosed()
      assert(safeFile(name), 'UNSAFE_PATH', 'Artifact name must be a portable flat filename')
      assert(typeof mediaType === 'string' && /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/.test(mediaType), 'INVALID_ARTIFACT', 'Invalid artifact media type')
      assert(names.size < maxArtifacts && !names.has(name.toLowerCase()), 'ARTIFACT_LIMIT', 'Artifact name already used or count exceeded')
      names.add(name.toLowerCase())
    }
    const publish = async (name, mediaType, expectedBytes, producer) => {
      allocate(name, mediaType)
      assert(expectedBytes <= maxArtifactBytes && committedBytes + pendingBytes + expectedBytes <= maxTotalArtifactBytes, 'ARTIFACT_LIMIT', 'Artifact byte limit exceeded')
      pendingBytes += expectedBytes
      const destination = path.join(published, name)
      let out, completed = false
      try {
        await checkContainedDirectory(published, published)
        failWhenClosed()
        const hash = createHash('sha256')
        out = await fs.open(destination, 'wx', 0o600)
        let bytes = 0
        const push = async data => {
          failWhenClosed()
          bytes += data.length
          assert(bytes <= expectedBytes, 'ARTIFACT_LIMIT', 'Artifact grew while being copied')
          let offset = 0
          while (offset < data.length) {
            const {bytesWritten} = await out.write(data, offset, data.length - offset)
            assert(bytesWritten > 0, 'ARTIFACT_WRITE', 'Artifact write did not make progress')
            offset += bytesWritten
          }
          hash.update(data)
        }
        await producer(push)
        assert(bytes === expectedBytes, 'INVALID_ARTIFACT', 'Artifact length changed while being copied')
        await out.sync()
        await out.close(); out = undefined
        failWhenClosed()
        const artifact = {name, relativePath: `runs/${runId}/artifacts/${name}`, mediaType, bytes, sha256: hash.digest('hex')}
        committedBytes += bytes
        artifacts.push(artifact)
        completed = true
        return {...artifact}
      } finally {
        await out?.close()
        pendingBytes -= expectedBytes
        if (!completed) await fs.rm(destination, {force: true})
      }
    }
    // Observe all asynchronous writes even when a skill neglects to await them.
    const track = task => {
      const promise = Promise.resolve().then(task)
      pending.add(promise)
      promise.catch(() => {}) // awaited collectively before receipt
      return promise
    }
    function writeArtifact(name, content, {mediaType = 'application/octet-stream'} = {}) {
      return track(async () => {
        failWhenClosed()
        assert(typeof content === 'string' || content instanceof Uint8Array, 'INVALID_ARTIFACT', 'Artifact must be string or bytes')
        const length = typeof content === 'string' ? Buffer.byteLength(content) : content.byteLength
        assert(length <= maxArtifactBytes, 'ARTIFACT_LIMIT', 'Artifact byte limit exceeded')
        const bytes = Buffer.from(content)
        return publish(name, mediaType, bytes.length, push => push(bytes))
      })
    }
    function registerArtifact(name, source, {mediaType = 'application/octet-stream'} = {}) {
      return track(async () => {
        failWhenClosed()
        assert(typeof source === 'string' && path.isAbsolute(source) && path.dirname(source) === artifactDirectory && safeFile(path.basename(source)), 'UNSAFE_PATH', 'Artifact source must be a direct file in the staging directory')
        await checkContainedDirectory(artifactDirectory, artifactDirectory)
        const handle = await checkedFileHandle(source)
        try {
          const stat = await handle.stat()
          return await publish(name, mediaType, stat.size, async push => {
            const buffer = Buffer.allocUnsafe(256 * 1024)
            let offset = 0
            while (offset < stat.size) {
              failWhenClosed()
              const {bytesRead} = await handle.read(buffer, 0, Math.min(buffer.length, stat.size - offset), offset)
              assert(bytesRead > 0, 'INVALID_ARTIFACT', 'Artifact shrank while being copied')
              await push(buffer.subarray(0, bytesRead))
              offset += bytesRead
            }
            const after = await handle.stat()
            assert(after.size === stat.size && after.mtimeMs === stat.mtimeMs && after.nlink === 1, 'INVALID_ARTIFACT', 'Artifact changed while being copied')
          })
        } finally { await handle.close() }
      })
    }
    let rejectStop
    const stopPromise = new Promise((_, reject) => { rejectStop = reject })
    // Reject only once; timeout is cooperative (no unsafe attempt to terminate arbitrary JS).
    const abort = status => {
      if (stop) return
      stop = status; active = false
      const error = new SkillRuntimeError(status === 'timed_out' ? 'TIMEOUT' : 'CANCELLED', status === 'timed_out' ? 'Skill exceeded deadline; cooperative cancellation requested' : 'Skill cancellation requested')
      controller.abort(error); rejectStop(error)
    }
    const onAbort = () => abort('cancelled')
    const ctx = Object.freeze({runId, signal: controller.signal, artifactDirectory, writeArtifact, registerArtifact})
    let status, output, error
    try {
      signal?.addEventListener('abort', onAbort, {once: true})
      if (signal?.aborted) onAbort()
      timer = setTimeout(() => abort('timed_out'), timeoutMs)
      execution = Promise.resolve().then(() => {
        failWhenClosed()
        return skill.execute(normalizedInput, ctx)
      })
      const complete = execution.then(async result => {
        // Prevent writes from detached callbacks after execute completes.
        // Existing writes must complete and validate before success.
        for (;;) {
          const batch = [...pending]
          await Promise.all(batch)
          if (batch.length === pending.size) break
        }
        failWhenClosed()
        return normalize(skill.validateOutput, result, 'output')
      })
      output = await Promise.race([complete, stopPromise])
      status = 'succeeded'
    } catch (failure) {
      status = stop || 'failed'; error = errorReceipt(failure)
    } finally {
      active = false
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      await Promise.allSettled([...pending])
    }
    if (status !== 'succeeded') {
      await fs.rm(published, {recursive: true, force: true})
      artifacts.length = 0
    } else await syncDirectory(published)
    const receipt = {
      runId, skillId, version: skill.version, status, startedAt, finishedAt: new Date().toISOString(),
      ...(status === 'succeeded' ? {output} : {error}), artifacts: artifacts.sort((a,b) => a.name.localeCompare(b.name)),
    }
    await writeReceipt(runDir, receipt)
    // If timed out, the trusted handler may still be unwinding. Do not remove its
    // staging directory underneath a running native process. Late artifact writes
    // remain disabled; cleanup occurs after its promise settles.
    const cleanup = () => fs.rm(artifactDirectory, {recursive: true, force: true}).catch(() => {})
    if (stop && execution) execution.then(cleanup, cleanup)
    else await cleanup()
    return receipt
  }
  return Object.freeze({listSkills, run, readReceipt})
}
