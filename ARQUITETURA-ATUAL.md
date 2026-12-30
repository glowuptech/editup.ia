# Arquitetura atual

## Visão em camadas

1. **Interfaces**: o fluxo atual de UI em `components/editup/copilot-panel.tsx` e `components/editup/autoedit-dialog.tsx` usa `lib/editup/store.tsx` e o motor compartilhado. Há também componentes legados em `components/Copilot.jsx`, `components/EditingWorkflow.jsx` e `components/Editor.jsx`; não confundir esses caminhos com o painel atual sem conferir seus chamadores.
2. **Orquestração cliente**: `lib/agent/client.mjs` executa o laço do agente e faz chamadas de ferramenta no cliente ou `/api/agent/tool`. `lib/autoedit/client.mjs` conduz análise, transcrição, geração de plano, montagem e revisão do AutoEdit.
3. **Modelo/serviços**: `app/api/agent/step/route.js` oferece Responses API com ferramentas; `/api/agent/tool` executa ferramentas de servidor/delegação. `/api/copilot` classifica comandos limitados. `/api/autoedit/transcribe` transcreve WAV com timestamps por palavra; `/api/autoedit/creative` faz direção criativa estruturada. OpenAI é encapsulado em `lib/openai/`.
4. **Motor da timeline**: `lib/engine/engine.mjs` valida e aplica operações sobre um draft do projeto; `lib/editup/store.tsx` fornece o estado vivo e o histórico. Operações são tipadas, em lotes e com undo/runId.
5. **Análise/planejamento**: `lib/autoedit/analysis-core.mjs` detecta sentenças, fillers, repetições e pistas semânticas. `planner.mjs` produz plano determinístico por pausas/retakes; `creative.mjs` aplica decisões limitadas do modelo; `schema.mjs` valida estruturas/refs; `compose.mjs` traduz o plano em operações da timeline; `review.mjs` compara timeline e plano e corrige alguns problemas estruturais.
6. **Composição e exportação**: templates são carregados de `templates/<id>/template.json` e `composition.js`. `lib/composition/` fornece sandbox/validação. O export Remotion recebe projeto e arquivos, valida referências e renderiza MP4 em ambiente temporário usando `remotion/entry.tsx`.

## Dois fluxos de IA diferentes

### Agente geral

`SYSTEM_PROMPT` em `lib/agent/tools.mjs` instrui o modelo a inspecionar timeline e mídia, consultar skills para tarefas especializadas, planejar operações pequenas, validar motions e chamar auditoria/previews antes de responder. `runAgent` limita a 40 passos, mantém histórico de conversa na chamada e cache de transcrição local por execução. Ferramentas de timeline são executadas no cliente contra o projeto vivo; skills/templates/delegação são atendidas pelo servidor. O servidor não recebe o objeto inteiro do editor para aplicar operações: a mutação do projeto ocorre no cliente através de `applyEngineOps`.

### AutoEdit

`runAutoEdit` não é um planner de IA end-to-end. A segmentação e seleção de cortes vêm do planner determinístico; fala é enviada para `/api/autoedit/transcribe`; uma etapa criativa opcional envia transcript e amostras de quadro a `/api/autoedit/creative`, que retorna escolhas em schema restrito. O cliente monta a timeline localmente e chama revisão estrutural. A implementação pode manter o plano determinístico quando a chamada criativa falha (a exceção é modo de efeitos selecionados, com fallback local específico).

## Segurança e validação observáveis

- Zod valida payloads de várias rotas; `openai/route.mjs` aplica guard/rate limit e chave server-side nas rotas que o usam.
- O motor verifica IDs, duração, faixas bloqueadas, limites de mídia e parâmetros; `applyEngineOps` usa lote transacional por cópia do estado (ver final do arquivo).
- `add_text_effect` usa IDs/params de catálogo; composições têm sandbox VM e teste de vários instantes; o export exige que o código do motion corresponda ao template registrado.
- Ferramentas de skill aceitam apenas paths dentro do diretório real da skill e restringem extensões/tamanho/tempo de execução. Ainda precisa de avaliação independente de risco operacional e isolamento do processo.

## Dependências externas principais

Conforme `package.json`: `ai` e Responses/OpenAI como fornecedor; Remotion (`remotion`, bundler, renderer, player) para composição/render; `ffmpeg-static`, `ffprobe-static`, `mediabunny`, `@napi-rs/canvas` para mídia/áudio/render/análise; `zod` para validação; Supabase e Vercel Blob para subsistemas de projeto/storage. O lockfile no pacote fixa a árvore instalada no commit. Nenhuma chave foi incluída.

## Não inferir

Presença de código de uma biblioteca não prova que todas as telas/fluxos a chamem. Presença de uma skill não prova que o agente a seleciona ou a executa. Remotion é usado no caminho explícito de exportação; isso não implica que toda edição auto-gerada receba motion, nem que o app faça render final automaticamente.
