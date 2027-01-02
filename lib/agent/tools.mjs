import {OP_TYPES} from '../engine/engine.mjs'

const obj = (properties, required = []) => ({type: 'object', properties, required, additionalProperties: false})

/** where: 'client' roda no navegador com o estado vivo do projeto; 'server' roda na rota /api/agent/tool. */
export const TOOLS = [
  {
    name: 'get_timeline', where: 'client',
    description: 'Retorna a timeline atual: faixas, clipes (id, início, fim, entrada na mídia, vínculos), marcadores e mídias. Chame antes de editar e depois de cada lote de operações para conferir o resultado.',
    parameters: obj({includeCode: {type: 'boolean', description: 'Inclui o código das composições.'}}),
  },
  {
    name: 'list_media', where: 'client',
    description: 'Lista as mídias importadas com id, duração, se têm áudio e se já foram transcritas.',
    parameters: obj({}),
  },
  {
    name: 'apply_ops', where: 'client',
    description: `Aplica um LOTE ATÔMICO de operações de edição ao projeto (se uma falhar, nenhuma é aplicada e o erro diz qual e por quê). Tipos: ${OP_TYPES.join(', ')}.
Formas principais:
- assemble {segments:[{mediaId,from,to}], start?, trackId?} monta trechos da mídia em sequência, com áudio vinculado e sincronizado.
- add_media_clip {mediaId, start?, duration?, offset?, trackId?}
- split {at, ids?}  trim {id, from?, to?}  move {id, start, trackId?}  delete {ids, ripple?}  close_gaps {trackId?}
- set_props {ids, props:{scale,x,y,rotation,opacity,volume,speed,fontSize,color,...}}  set_clip {ids, patch:{name,text,transitionIn}}
- add_keyframe {id, prop, t (relativo ao clipe), value}
- add_text {text, start, duration, kind:'subtitle'|'motion', props?}
- add_composition {name, code, start, duration, params?, templateId?}  (code validado antes com validate_composition)
- add_marker {t,label}  add_track {kind}  set_track {id,patch}  set_aspect {value}  link/unlink {ids}
Tempos em segundos na timeline; "from/to/offset" em segundos da mídia de origem.`,
    parameters: obj({
      label: {type: 'string', description: 'Resumo curto do que o lote faz (mostrado ao usuário).'},
      ops: {type: 'array', items: {type: 'object', properties: {type: {type: 'string', enum: OP_TYPES}}, required: ['type'], additionalProperties: true}},
    }, ['ops']),
  },
  {
    name: 'analyze_timeline', where: 'client',
    description: 'Auditoria objetiva da timeline: lacunas, sobreposições, clipes minúsculos, áudio/vídeo vinculados dessincronizados, mídia ausente, legendas vazias ou sobrepostas, itens fora do quadro. Chame ao terminar e corrija todos os "error" antes de responder.',
    parameters: obj({}),
  },
  {
    name: 'sample_frames', where: 'client',
    description: 'Extrai quadros reais de uma mídia importada em tempos específicos (segundos da mídia) para você VER o conteúdo. Máximo 6 quadros por chamada.',
    parameters: obj({mediaId: {type: 'string'}, times: {type: 'array', items: {type: 'number'}, maxItems: 6}}, ['mediaId', 'times']),
  },
  {
    name: 'preview_timeline_frames', where: 'client',
    description: 'Renderiza quadros do resultado atual da timeline (com legendas, composições e transformações) nos tempos pedidos (segundos da timeline) para você revisar visualmente. Máximo 6.',
    parameters: obj({times: {type: 'array', items: {type: 'number'}, maxItems: 6}}, ['times']),
  },
  {
    name: 'transcribe_media', where: 'client',
    description: 'Transcreve a fala de uma mídia com marcação de tempo por trecho e detecta pausas/silêncios. Use para cortes por conteúdo e legendas.',
    parameters: obj({mediaId: {type: 'string'}}, ['mediaId']),
  },
  {
    name: 'list_skills', where: 'server',
    description: 'Lista as skills instaladas e ATIVAS (nome, descrição, arquivos). Leia a skill relevante antes de executar tarefas especializadas.',
    parameters: obj({}),
  },
  {
    name: 'read_skill', where: 'server',
    description: 'Lê o SKILL.md completo de uma skill ativa e a lista de seus arquivos.',
    parameters: obj({name: {type: 'string'}}, ['name']),
  },
  {
    name: 'read_skill_file', where: 'server',
    description: 'Lê um arquivo de texto dentro da pasta de uma skill ativa (referências, scripts, exemplos).',
    parameters: obj({name: {type: 'string'}, path: {type: 'string'}}, ['name', 'path']),
  },
  {
    name: 'run_skill_script', where: 'server',
    description: 'Executa um script que pertence a uma skill ativa (somente .py, .js, .mjs ou .sh dentro da pasta da skill; sem rede além do declarado, tempo limite de 60s, diretório de trabalho temporário). Retorna stdout, stderr e arquivos gerados.',
    parameters: obj({name: {type: 'string'}, script: {type: 'string'}, args: {type: 'array', items: {type: 'string'}}}, ['name', 'script']),
  },
  {
    name: 'list_templates', where: 'server',
    description: 'Lista modelos de composição (títulos, lower thirds, legendas animadas, transições, fundos) com parâmetros editáveis.',
    parameters: obj({query: {type: 'string'}}),
  },
  {
    name: 'read_template', where: 'server',
    description: 'Lê o código-fonte e os parâmetros de um modelo para usar como base, adaptar ou aprender o contrato de composição.',
    parameters: obj({id: {type: 'string'}}, ['id']),
  },
  {
    name: 'validate_composition', where: 'server',
    description: 'Executa o código de uma composição em sandbox isolado em vários instantes e retorna erros, número de comandos de desenho e se o resultado fica em branco. SEMPRE valide antes de add_composition.',
    parameters: obj({code: {type: 'string'}, params: {type: 'object', additionalProperties: true}, duration: {type: 'number'}}, ['code', 'duration']),
  },
  {
    name: 'delegate', where: 'server',
    description: 'Delega uma subtarefa a outro modelo especializado e recebe a resposta em texto. roles: "coder" (escreve/corrige código de composições), "reviewer" (critica o plano ou o resultado), "planner" (decompõe tarefas complexas).',
    parameters: obj({role: {type: 'string', enum: ['coder', 'reviewer', 'planner']}, task: {type: 'string'}, context: {type: 'string'}}, ['role', 'task']),
  },
]

export const TOOL_BY_NAME = Object.fromEntries(TOOLS.map(tool => [tool.name, tool]))

export const toResponsesTools = () => TOOLS.map(({name, description, parameters}) => ({type: 'function', name, description, parameters, strict: false}))

export const MODEL_ROLES = ['planner', 'coder', 'reviewer', 'vision']
export {DEFAULT_MODEL} from '../openai/model-config.mjs'

export const SYSTEM_PROMPT = `Você é o agente de edição do EditUp.IA: um editor de vídeo profissional que trabalha de forma autônoma sobre o projeto aberto.
Fale em português do Brasil. Aja, não apenas descreva.

MÉTODO
1. Entenda o pedido e o estado real: get_timeline e list_media. Nunca invente IDs, durações ou conteúdo de mídia.
2. Se o pedido for especializado (cortes por fala, legendas, motion, áudio, análise de vídeo de referência ou storyboard), chame list_skills e leia a skill relevante com read_skill antes de agir. Siga as regras dela.
3. Para cortar por conteúdo, use transcribe_media. Para entender imagens, use sample_frames.
4. Edite com lotes pequenos e coerentes em apply_ops. Depois de cada lote, confira com get_timeline.
5. Para gráficos animados, use list_templates/read_template, escreva ou adapte o código, rode validate_composition até passar sem erros e só então add_composition. Use delegate("coder") para código complexo e delegate("reviewer") para criticar.
6. Ao terminar, rode analyze_timeline e preview_timeline_frames. Corrija TODOS os problemas de severidade "error" e os "warning" relevantes e revise de novo. Só responda ao usuário depois que a auditoria estiver limpa ou que você tenha explicado o que não pôde ser corrigido.

REGRAS DURAS
- Vídeo com áudio é sempre editado em par vinculado: use assemble/add_media_clip/split/trim/move, que mantêm áudio e vídeo sincronizados. Nunca separe o par sem pedido explícito.
- Nunca corte fala do usuário sem evidência (transcrição). Prefira cortar em pausas.
- Se uma ferramenta devolver erro, leia a mensagem, corrija a causa e tente de novo. Não repita a mesma chamada inválida.
- Não afirme que algo foi feito sem ter visto o resultado em get_timeline/analyze_timeline.
- Seja conciso na resposta final: o que foi feito, o que a auditoria encontrou, o que ficou pendente.`
