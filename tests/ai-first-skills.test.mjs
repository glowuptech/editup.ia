import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { createSkillRuntime } from '../lib/ai-first/skills/runtime.mjs'

async function rootFor(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'editup-trusted-skill-'))
  t.after(() => fs.rm(dir, {recursive: true, force: true}))
  return dir
}
const base = {
  id: 'demo.report', version: '1.0.0', requiredCapabilities: ['report.write'],
  validateInput(value) { assert.equal(typeof value.label, 'string'); return {label: value.label} },
  validateOutput(value) { assert.equal(value.ok, true); return value },
  async execute(input, ctx) {
    await ctx.writeArtifact('report.json', JSON.stringify(input), {mediaType: 'application/json'})
    return {ok: true}
  },
}
const build = (root, overrides = {}, config = {}) => createSkillRuntime({root, skills: [{...base, ...overrides}], capabilities: ['report.write'], ...config})
const call = (runtime, rest = {}) => runtime.run({skillId: base.id, input: {label: 'test'}, ...rest})
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

test('explicit capability registry lists but denies unavailable skills, unknowns and duplicates', async t => {
  const root = await rootFor(t)
  const runtime = build(root, {}, {capabilities: []})
  assert.deepEqual(runtime.listSkills(), [{id: base.id, version: base.version, requiredCapabilities: ['report.write'], available: false}])
  await assert.rejects(call(runtime), {code: 'CAPABILITY_DENIED'})
  await assert.rejects(call(runtime, {skillId: 'unknown'}), {code: 'UNKNOWN_SKILL'})
  assert.throws(() => createSkillRuntime({root, skills: [base, base]}), {code: 'INVALID_CONFIG'})
  assert.deepEqual(await fs.readdir(root), [])
})

test('validates input and stores actual content hash, portable receipt, and durable output', async t => {
  const root = await rootFor(t)
  const runtime = build(root)
  await assert.rejects(call(runtime, {input: {label: 1}}), {code: 'INVALID_INPUT'})
  await assert.rejects(call(runtime, {input: JSON.parse('{"label":"test","__proto__":{}}')}), {code: 'INVALID_INPUT'})
  const receipt = await call(runtime, {runId: 'fixed-run'})
  assert.equal(receipt.status, 'succeeded')
  assert.equal(receipt.artifacts.length, 1)
  const artifact = receipt.artifacts[0]
  const bytes = await fs.readFile(path.join(root, artifact.relativePath))
  assert.equal(bytes.toString(), '{"label":"test"}')
  assert.equal(artifact.bytes, bytes.length)
  assert.equal(artifact.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.deepEqual(await build(root).readReceipt('fixed-run'), receipt)
  await assert.rejects(call(runtime, {runId: 'fixed-run'}), {code: 'RUN_EXISTS'})
  await assert.rejects(call(runtime, {runId: '../path'}), {code: 'INVALID_RUN_ID'})
  await assert.rejects(call(runtime, {runId: 'nul'}), {code: 'INVALID_RUN_ID'})
  assert.equal(await fs.stat(path.join(root, 'runs', 'fixed-run', 'receipt.json')).then(x => x.isFile()), true)
  await assert.rejects(fs.stat(path.join(root, 'runs', 'fixed-run', 'staging')), {code: 'ENOENT'})
})

test('stages and streams a media artifact without accepting sources outside run scratch', async t => {
  const root = await rootFor(t)
  const binary = Buffer.alloc(700_000, 171)
  const runtime = build(root, {
    async execute(input, ctx) {
      const file = path.join(ctx.artifactDirectory, 'video.bin')
      await fs.writeFile(file, binary)
      await ctx.registerArtifact('edited.bin', file, {mediaType: 'application/octet-stream'})
      return {ok: true}
    },
  })
  const receipt = await call(runtime)
  assert.equal(receipt.status, 'succeeded')
  assert.equal(receipt.artifacts[0].bytes, binary.length)
  assert.deepEqual(await fs.readFile(path.join(root, receipt.artifacts[0].relativePath)), binary)
  const outside = path.join(root, 'original.bin')
  await fs.writeFile(outside, 'private')
  const denied = await call(build(root, {async execute(input, ctx) {
    await ctx.registerArtifact('copy.bin', outside)
    return {ok: true}
  }}))
  assert.equal(denied.status, 'failed')
  assert.equal(denied.error.code, 'UNSAFE_PATH')
  assert.equal(await fs.readFile(outside, 'utf8'), 'private')
})

test('blocks traversal, Windows special filenames, links and duplicate/colliding IDs', async t => {
  const root = await rootFor(t)
  for (const name of ['../escape.txt', '/escape.txt', 'a\\b', 'NUL.txt', 'file.', 'a:b', '.hidden']) {
    const receipt = await call(build(root, {async execute(input, ctx) {
      await ctx.writeArtifact(name, 'no'); return {ok: true}
    }}))
    assert.equal(receipt.status, 'failed')
    assert.equal(receipt.error.code, 'UNSAFE_PATH', name)
    assert.deepEqual(receipt.artifacts, [])
  }
  const outside = path.join(root, 'source.dat')
  await fs.writeFile(outside, 'original')
  const hardLink = await call(build(root, {async execute(input, ctx) {
    const source = path.join(ctx.artifactDirectory, 'linked.dat')
    await fs.link(outside, source)
    await ctx.registerArtifact('link.dat', source); return {ok: true}
  }}))
  assert.equal(hardLink.error.code, 'UNSAFE_PATH')
  if (process.platform !== 'win32') {
    const symLink = await call(build(root, {async execute(input, ctx) {
      const source = path.join(ctx.artifactDirectory, 'linked.dat')
      await fs.symlink(outside, source)
      await ctx.registerArtifact('copy.dat', source); return {ok: true}
    }}))
    assert.equal(symLink.error.code, 'UNSAFE_PATH')
  }
  assert.equal(await fs.readFile(outside, 'utf8'), 'original')
  const duplicate = await call(build(root, {async execute(input, ctx) {
    await ctx.writeArtifact('A.dat', 'a'); await ctx.writeArtifact('a.dat', 'b'); return {ok: true}
  }}))
  assert.equal(duplicate.status, 'failed')
  assert.equal(duplicate.error.code, 'ARTIFACT_LIMIT')
  assert.deepEqual(duplicate.artifacts, [])
})

test('does not accept symlink runtime root or runs directory', {skip: process.platform === 'win32'}, async t => {
  const root = await rootFor(t)
  const target = path.join(root, 'target')
  await fs.mkdir(target)
  const link = path.join(root, 'link')
  await fs.symlink(target, link)
  await assert.rejects(call(build(link)), {code: 'UNSAFE_PATH'})
  const storage = path.join(root, 'storage')
  await fs.mkdir(storage)
  await fs.symlink(target, path.join(storage, 'runs'))
  await assert.rejects(call(build(storage)), {code: 'UNSAFE_PATH'})
  assert.deepEqual(await fs.readdir(target), [])
})

test('fails malformed output and incomplete asynchronous writes, enforces budgets', async t => {
  const root = await rootFor(t)
  const malformed = await call(build(root, {async execute(input, ctx) {
    await ctx.writeArtifact('before.txt', 'no'); return {ok: false}
  }}))
  assert.equal(malformed.error.code, 'INVALID_OUTPUT')
  assert.deepEqual(malformed.artifacts, [])
  assert.equal((await build(root).readReceipt(malformed.runId)).status, 'failed')
  await assert.rejects(fs.stat(path.join(root, 'runs', malformed.runId, 'artifacts')), {code: 'ENOENT'})
  const tooBig = await call(build(root, {async execute(input, ctx) {
    ctx.writeArtifact('bad.txt', 'too much') // not awaited but failure must be observed
    return {ok: true}
  }}, {maxArtifactBytes: 2}))
  assert.equal(tooBig.status, 'failed')
  assert.equal(tooBig.error.code, 'ARTIFACT_LIMIT')
  const combined = await call(build(root, {async execute(input, ctx) {
    await Promise.all([ctx.writeArtifact('a.dat', '123'), ctx.writeArtifact('b.dat', '456')]); return {ok: true}
  }}, {maxArtifactBytes: 4, maxTotalArtifactBytes: 5}))
  assert.equal(combined.error.code, 'ARTIFACT_LIMIT')
})

test('timeout and cancellation are cooperative, persist status, and reject late publication', async t => {
  const root = await rootFor(t)
  let lateError, gotAbort = false
  const runtime = build(root, {async execute(input, ctx) {
    await new Promise(resolve => ctx.signal.addEventListener('abort', () => { gotAbort = true; resolve() }, {once: true}))
    try { await ctx.writeArtifact('late.txt', 'no') } catch (error) { lateError = error.code }
    return {ok: true}
  }})
  const timed = await call(runtime, {timeoutMs: 15})
  assert.equal(gotAbort, true)
  assert.equal(timed.status, 'timed_out')
  assert.equal(timed.error.code, 'TIMEOUT')
  assert.deepEqual(timed.artifacts, [])
  assert.equal(lateError, 'RUN_CLOSED')
  assert.equal((await runtime.readReceipt(timed.runId)).status, 'timed_out')
  const controller = new AbortController()
  controller.abort()
  const cancelled = await call(runtime, {signal: controller.signal})
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.error.code, 'CANCELLED')
  const slow = await call(build(root, {async execute() { await sleep(75); return {ok: true} }}), {timeoutMs: 5})
  assert.equal(slow.status, 'timed_out')
  await sleep(100) // allow trusted handler to unwind before deleting test root
})
