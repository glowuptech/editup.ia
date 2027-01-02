// Deliberately restricted, shared JSON Schema dialect for provider structured outputs.
// Unsupported keywords are rejected before issuing a potentially paid request.
const annotations = new Set(['description', 'title'])
const constraints = new Set(['minLength', 'maxLength', 'minItems', 'maxItems', 'minimum', 'maximum'])
const knownTypes = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])
const own = (o, key) => Object.hasOwn(o, key)
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isPlainObject = value => isObject(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value))
const isPrimitive = v => v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))
const fail = message => { throw new TypeError(message) }

export function checkSchema(schema) {
  let nodes = 0
  function visit(node, depth) {
    if (!isPlainObject(node) || depth > 20 || ++nodes > 500) fail('Schema inválido ou complexo demais.')
    const allowed = new Set([...annotations, 'enum', 'const'])
    if (own(node, 'anyOf')) {
      allowed.add('anyOf')
      if (own(node, 'type') || own(node,'enum') || own(node,'const') || !Array.isArray(node.anyOf) || !node.anyOf.length || node.anyOf.length > 16) fail('anyOf inválido.')
      for (const alternative of node.anyOf) visit(alternative, depth + 1)
    } else {
      allowed.add('type')
      if (!knownTypes.has(node.type)) fail('Tipo de schema não suportado.')
      if (node.type === 'object') {
        for (const k of ['properties', 'required', 'additionalProperties']) allowed.add(k)
        if (!isPlainObject(node.properties) || node.additionalProperties !== false || !Array.isArray(node.required)) fail('Objetos exigem properties, required e additionalProperties=false.')
        const keys = Object.keys(node.properties)
        if (node.required.length !== keys.length || new Set(node.required).size !== keys.length || !keys.every(k => node.required.includes(k))) fail('Todas as propriedades do objeto devem ser obrigatórias; use anyOf com null para opcionais.')
        for (const child of Object.values(node.properties)) visit(child, depth + 1)
      }
      if (node.type === 'array') {
        for (const k of ['items', 'minItems', 'maxItems']) allowed.add(k)
        visit(node.items, depth + 1)
      }
      if (node.type === 'string') for (const k of ['minLength', 'maxLength']) allowed.add(k)
      if (node.type === 'number' || node.type === 'integer') for (const k of ['minimum', 'maximum']) allowed.add(k)
    }
    for (const k of Object.keys(node)) {
      if (!allowed.has(k)) fail('Palavra-chave de schema não suportada: ' + k)
      if (annotations.has(k) && typeof node[k] !== 'string') fail('Anotação de schema inválida.')
      if (constraints.has(k) && (!Number.isFinite(node[k]) || (['minItems','maxItems','minLength','maxLength'].includes(k) && (!Number.isInteger(node[k]) || node[k] < 0)))) fail('Restrição de schema inválida.')
    }
    if (own(node, 'enum') && (!Array.isArray(node.enum) || !node.enum.length || !node.enum.every(isPrimitive))) fail('enum exige valores primitivos.')
    if (own(node, 'const') && !isPrimitive(node.const)) fail('const exige valor primitivo.')
    for (const [min,max] of [['minimum','maximum'],['minLength','maxLength'],['minItems','maxItems']]) {
      if (own(node,min) && own(node,max) && node[min] > node[max]) fail('Intervalo de schema inválido.')
    }
  }
  if (schema?.type !== 'object') fail('O schema raiz deve ser um objeto.')
  visit(schema, 0)
  return schema
}

function matches(node, value) {
  if (own(node,'enum') && !node.enum.some(v => v === value)) return false
  if (own(node,'const') && node.const !== value) return false
  if (own(node, 'anyOf')) return node.anyOf.some(child => matches(child,value))
  switch (node.type) {
    case 'object': return isObject(value) &&
      Object.keys(value).every(k => own(node.properties,k)) &&
      node.required.every(k => own(value,k) && matches(node.properties[k], value[k]))
    case 'array': return Array.isArray(value) &&
      (node.minItems === undefined || value.length >= node.minItems) &&
      (node.maxItems === undefined || value.length <= node.maxItems) &&
      value.every(v => matches(node.items,v))
    case 'string': {
      if (typeof value !== 'string') return false
      const length = [...value].length
      return (node.minLength === undefined || length >= node.minLength) && (node.maxLength === undefined || length <= node.maxLength)
    }
    case 'integer':
    case 'number': return typeof value === 'number' && Number.isFinite(value) &&
      (node.type !== 'integer' || Number.isInteger(value)) &&
      (node.minimum === undefined || value >= node.minimum) &&
      (node.maximum === undefined || value <= node.maximum)
    case 'boolean': return typeof value === 'boolean'
    case 'null': return value === null
    default: return false
  }
}

/** Validate model output locally; never trust a provider's schema guarantee alone. */
export function parseStructuredOutput(text, schema) {
  let value
  try { value = JSON.parse(text) }
  catch { fail('A IA retornou JSON inválido.') }
  if (!matches(schema, value)) fail('A IA retornou um objeto que não atende ao schema.')
  return value
}

/** Provider grammar dialects differ on range/count/length restrictions. Keep them
 * in the local contract; send simple type grammar plus descriptive hints. */
export function providerSchema(schema) {
  function visit(node) {
    const wire = {...node}
    if (node.properties) wire.properties=Object.fromEntries(Object.entries(node.properties).map(([key,child]) => [key,visit(child)]))
    if (node.items) wire.items=visit(node.items)
    if (node.anyOf) wire.anyOf=node.anyOf.map(visit)
    const hints=[]
    for (const key of constraints) {
      if (own(wire,key)) {
        hints.push(key+'='+wire[key])
        delete wire[key]
      }
    }
    if (hints.length) wire.description=[node.description,'Constraints: '+hints.join(', ')].filter(Boolean).join(' ')
    return wire
  }
  return visit(schema)
}
