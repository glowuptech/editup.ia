# Runtime de skills AI-first (incremento inicial)

Este módulo Node.js é independente de React, da timeline, do estado de navegador
e dos provedores de IA. Executa **somente adapters implementados e registrados
pelo mantenedor**, com um contrato explícito de entrada/saída. O catálogo de
capacidades informa quais adapters estão disponíveis; permissões são uma lista
configurada pelo backend, nunca concedidas pelo prompt.

```js
import {createSkillRuntime} from './runtime.mjs'
import path from 'node:path'

const runtime = createSkillRuntime({
  root: path.resolve('.editup', 'ai-first-skills'),
  capabilities: ['report.write'],
  skills: [{
    id: 'report.example', version: '1.0.0',
    requiredCapabilities: ['report.write'],
    validateInput(input) {
      if (typeof input.text !== 'string') throw new Error('text required')
      return {text: input.text}
    },
    validateOutput(output) {
      if (output.ok !== true) throw new Error('invalid output')
      return output
    },
    async execute(input, context) {
      await context.writeArtifact('report.txt', input.text, {mediaType: 'text/plain'})
      return {ok: true}
    },
  }],
})
const receipt = await runtime.run({skillId: 'report.example', input: {text: 'Olá'}})
console.log(receipt.status, receipt.artifacts)
```

Para um adapter nativo que gera mídia: escreva em
`path.join(context.artifactDirectory, 'edited.mp4')`, espere a finalização do
processo e registre o resultado via
`await context.registerArtifact('edited.mp4', caminhoAbsoluto, {mediaType:'video/mp4'})`.
O registro copia em blocos (sem carregar vídeo inteiro em RAM), limita bytes,
recusa links e gera SHA-256. A pasta de staging é distinta dos artefatos publicados
e é removida ao finalizar. Arquivos originais são imutáveis por contrato do adapter.

Cada execução reserva exclusivamente um diretório de run. O resultado final é
`runs/<id>/receipt.json`, com status, versão de skill, timestamps, resultado
validado e relação de artefatos (`name`, `relativePath`, `mediaType`, `bytes`,
`sha256`). Nunca trate uma pasta sem receipt de sucesso como entrega completa.
Em erro, cancelamento ou timeout, não são publicados artefatos bem-sucedidos.
Erros de autorização ou entrada são rejeitados antes do início da execução.

## Limites e próximo incremento

- **Não é sandbox de segurança.** O registro contém exclusivamente funções
  confiáveis incluídas na aplicação, executadas dentro do processo Node.
  Arquivos SKILL.md de terceiros são documentação não confiável, não executáveis.
  Adapters devem limitar ferramentas/argumentos, caminhos de entrada autorizados,
  credenciais e acessos. O diretório de runtime precisa pertencer à aplicação e
  não pode ser gravável por processos externos não confiáveis.
- Timeout e AbortSignal são cooperativos: o adapter nativo deve obedecer o sinal,
  encerrar seus subprocessos e aguardar a saída. Um adapter JS travado não pode
  ser interrompido à força pelo runtime. Chamadas tardias de publicação são
  bloqueadas e o staging é limpo quando o adapter cancelar/finalizar. Isolamento
  real de código de terceiros requer processo separado, orçamento de CPU/RAM,
  restrições do sistema operacional, ACL e supervisão.
- Uma interrupção abrupta do processo pode deixar run sem receipt. Leitores
  devem tratá-lo como incompleto. Recuperação automática do diário, retenção,
  verificação periódica de hashes e cotas globais em disco ainda não existem.
- Whisper, Remotion e outros engines são adapters futuros: registrar funções
  explícitas, versões e capacidades, validar contratos e conectar a ferramentas
  instaladas/verificadas. Não são baixados nem executados por este módulo.
- A registry legada permanece sem mudanças neste incremento; ela **não** é a
  fronteira de confiança do novo runtime. Ainda é necessário integrar o
  orquestrador e a UI e desativar/isolá-la em futuras fases.

Testes offline: `node --test tests/ai-first-skills.test.mjs`.
