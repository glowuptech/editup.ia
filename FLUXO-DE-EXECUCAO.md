# Fluxo de execução

## A. Comando de edição pelo agente geral

1. Usuário envia mensagem em `components/editup/copilot-panel.tsx`; o painel chama `runAgent` (`lib/agent/client.mjs`) com projeto atual, histórico/modelos configurados e `runId`.
2. O cliente posta `{model,input}` em `/api/agent/step`. A rota valida entrada, escolhe modelo configurado ou `DEFAULT_MODEL`, injeta `SYSTEM_PROMPT` e as definições de funções de `TOOLS` e chama `createResponse`.
3. A resposta pode ser mensagem final ou function calls. `runAgent` processa chamadas sequencialmente (ferramentas paralelas desabilitadas na rota): funções locais usam estado/editor do cliente; as outras são postadas em `/api/agent/tool`.
4. `apply_ops` passa lote a `ed.applyEngineOps`. O motor valida e aplica ao estado vivo; falhas devolvem erro e nenhum lote parcial (a atomicidade por lote não torna toda a conversa multi-step transacional).
5. O resultado de ferramenta volta como `function_call_output`; o laço chama o modelo novamente, até resposta sem ferramentas ou 40 passos. Saída final sem texto cai em “Concluído.”; limite atingido gera erro que informa que operações anteriores permanecem na timeline.
6. As ferramentas `analyze_timeline` e `preview_timeline_frames` estão disponíveis e são recomendadas pelo prompt, mas o cumprimento depende do modelo chamar as ferramentas. `appliedBatches` conta lotes bem-sucedidos; não é prova semântica de qualidade.

### Segurança de composição

Se o modelo propõe motion via `add_composition`, a definição da ferramenta aconselha `list_templates`, `read_template` e `validate_composition`. A validação usa sandbox JS e amostra cinco tempos. A chamada de `add_composition` do motor aceita `code` não vazio; a regra “validar antes” é instrução do agente, não imposição geral do motor. O caminho de export Remotion impõe correspondência exata do código com um template registrado e valida de novo.

## B. Pedido simplificado do Copilot legado

`components/Copilot.jsx` faz primeiro roteamento local: skill match abre workflow; comandos que exigem análise de fala mostram instrução de workflow; demais enviam prompt para `/api/copilot`. A rota só classifica em uma ação única: formato, split, remove, montage, captions ou unsupported; se reenquadrar, recebe até três imagens. O cliente constrói proposta estruturada, chama `applyOperation` e pede confirmação “Aplicar proposta” antes do commit do resultado. Portanto, não é um agente que interpreta/executa qualquer edição em linguagem natural.

## C. AutoEdit automatizado

1. UI `autoedit-dialog` chama `runAutoEdit`; fontes são mídias de áudio/vídeo locais, não imagens nem efeitos/trilhas previamente importados.
2. Carrega catálogo via `/api/autoedit/resources` (templates, sounds, music, styles e features).
3. Para cada asset, decodifica metadados localmente, divide áudio com `speechAudio`, calcula silêncios e envia chunks WAV para `/api/autoedit/transcribe`. Resultado por palavra é deslocado para o tempo da mídia e mantido em cache em memória apenas durante o runtime do cliente.
4. `buildPlan` calcula recortes, roles, zooms, transições, legendas, gráficos semânticos, SFX e áudio. É lógica determinística com regras/thresholds locais, não resposta de um LLM.
5. Com fala e features criativas ativas, amostra no máximo 20 frames (concorrência 3) e envia transcrição/frames/plano para `/api/autoedit/creative`. A rota devolve decisões com Zod/schema; os IDs retornados são filtrados. Se houver falha, nota é anexada e em geral o plano determinístico continua.
6. `validatePlan` verifica referência, duração, catálogo, efeitos e sons. Se já houver clips, o usuário precisa autorizar substituir; então o cliente apaga clips via motor, configura aspect, importa áudio/SFX, converte plano em `assemble` + overlays/tracks/sons e executa `applyPlan` por lotes no mesmo runId.
7. Falha na montagem chama `revertRun`. Ao terminar, `reviewAndFix` roda `analyzeProject`, compara os clips de vídeo com o plano e verifica palavras cortadas, ausência de captions e algumas camadas. Pode fazer `close_gaps` e rever no máximo duas passagens. O retorno contém `review` e `skipped`; a UI precisa expor esses resultados para que avisos não passem despercebidos.
8. O fluxo não invoca Remotion no próprio AutoEdit; render ocorre em fluxo de export separado (`/api/export` com `engine=remotion`).

## D. Skills e motion planning

`lib/editing-skills.mjs` mapeia intents para modos de workflow. `lib/run-editing-skill.mjs` transcreve o áudio, pode pedir planejamento semântico para `/api/editing-skills`, cria proposta de cuts/segments e volta à UI para revisão. Skills Markdown dão instruções ao agente, mas não são executáveis por si mesmas; scripts pertencentes a uma skill são outra capacidade, limitada e exposta em `/api/agent/tool`.

## Eventos e estados importantes

- AutoEdit informa estados `analise`, `transcricao`, `planejamento`, `montagem`, `motion`, `revisao`; um estado `done` significa conclusão daquela etapa do fluxo, não comprovação de export/render MP4.
- O agente emite eventos thinking/tool_start/tool_end; erros de ferramentas são devolvidos ao modelo como resultado de ferramenta. Continuação do loop pode ocorrer após um erro.
- Uma mensagem verbal de conclusão não é prova independente: buscar `apply_ops` bem-sucedido e estado confirmado por `get_timeline`/`analyze_timeline`.
