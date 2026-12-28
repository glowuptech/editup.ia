import {spawn} from 'node:child_process'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const child = path.join(path.dirname(fileURLToPath(import.meta.url)), 'validate-child.mjs')

/** Roda a validação em um processo Node separado, sem variáveis de ambiente e com tempo limite (laços infinitos são mortos). */
export function validateComposition(payload, timeoutMs = 4000) {
  return new Promise(resolve => {
    const proc = spawn(process.execPath, [child], {env: {}, stdio: ['pipe', 'pipe', 'pipe']})
    let out = ''
    const timer = setTimeout(() => {proc.kill('SIGKILL');resolve({ok: false, errors: ['A composição excedeu o tempo limite (possível laço infinito).'], samples: [], warnings: []})}, timeoutMs)
    proc.stdout.on('data', d => {out += d;if (out.length > 200_000) proc.kill('SIGKILL')})
    proc.on('close', () => {
      clearTimeout(timer)
      try {resolve(JSON.parse(out))} catch {resolve({ok: false, errors: ['O validador não retornou um resultado.'], samples: [], warnings: []})}
    })
    proc.stdin.end(JSON.stringify(payload))
  })
}
