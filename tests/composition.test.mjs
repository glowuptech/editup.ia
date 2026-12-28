import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {validateComposition} from '../lib/composition/validate.mjs'

const root = path.join(process.cwd(), 'templates')

for (const id of fs.readdirSync(root)) {
  test(`modelo ${id} valida sem erros e anima`, async () => {
    const meta = JSON.parse(fs.readFileSync(path.join(root, id, 'template.json'), 'utf8'))
    const code = fs.readFileSync(path.join(root, id, 'composition.js'), 'utf8')
    const report = await validateComposition({code, params: meta.params, duration: meta.defaultDuration})
    assert.deepEqual(report.errors, [])
    assert.equal(report.ok, true)
  })
}

test('detecta resultado em branco', async () => {
  const report = await validateComposition({code: 'function render({ctx}) { ctx.save(); ctx.restore() }', duration: 2})
  assert.equal(report.ok, false)
  assert.match(report.errors[0], /nada/)
})

test('detecta exceção em tempo de execução', async () => {
  const report = await validateComposition({code: 'function render({ctx, params}) { ctx.fillText(params.missing.value, 0, 0) }', duration: 2})
  assert.equal(report.ok, false)
  assert.match(report.errors.join(' '), /t=/)
})

test('detecta coordenadas inválidas (NaN)', async () => {
  const report = await validateComposition({code: 'function render({ctx, t}) { ctx.fillRect(0, 0, NaN, 10) }', duration: 2})
  assert.equal(report.ok, false)
})

test('mata laço infinito pelo tempo limite', async () => {
  const report = await validateComposition({code: 'function render() { while (true) {} }', duration: 2}, 2500)
  assert.equal(report.ok, false)
})

test('erro de sintaxe é reportado', async () => {
  const report = await validateComposition({code: 'function render( {', duration: 2})
  assert.equal(report.ok, false)
  assert.match(report.errors[0], /compilar/)
})

test('código sem render é rejeitado', async () => {
  const report = await validateComposition({code: 'const x = 1', duration: 2})
  assert.equal(report.ok, false)
})
