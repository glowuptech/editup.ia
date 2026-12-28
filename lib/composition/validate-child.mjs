import {validate} from './sandbox.mjs'

let raw = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', chunk => {raw += chunk})
process.stdin.on('end', () => {
  try {
    process.stdout.write(JSON.stringify(validate(JSON.parse(raw))))
  } catch (error) {
    process.stdout.write(JSON.stringify({ok: false, errors: [`Falha interna do validador: ${error.message}`], samples: [], warnings: []}))
  }
})
