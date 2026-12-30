# Instruções da IA

Este inventário descreve os prompts e regras encontrados no código do checkout, não políticas de modelo externas. O arquivo-fonte com o texto integral é incluído em `lib/agent/tools.mjs` e prompts específicos em rotas.

## Agente geral — `SYSTEM_PROMPT` (`lib/agent/tools.mjs`)

- Papel: editor de vídeo autônomo do projeto aberto, responder em português brasileiro e agir.
- Método: primeiro `get_timeline` e `list_media`; não inventar IDs, duração nem conteúdo.
- Para tarefas especializadas (cortes por fala, legendas, motion, áudio, referência, storyboard): chamar `list_skills`, ler skill relevante e seguir regras.
- Cortes por fala usam `transcribe_media`; análise visual usa `sample_frames`.
- Editar em lotes pequenos por `apply_ops` e verificar timeline após cada lote.
- Para motions: consultar catálogo/código, validar composição, usar delegação coder/reviewer para código/plano complexo.
- Ao finalizar: `analyze_timeline`, `preview_timeline_frames`, corrigir errors e warnings relevantes, revisar de novo e não declarar sucesso sem auditoria ou explicar limites.
- Vídeo com áudio deve manter par vinculado; fala só pode ser cortada com evidência; preferir pausas.
- Após ferramenta falhar, interpretar erro e corrigir causa; não repetir chamada inválida igual.
- Resposta breve com realizado, achados e pendências.

## Prompts de tools (`app/api/agent/tool/route.js`)

- `coder`: JS puro de canvas 2D, função `render`, determinística em `t`; sem imports/rede/Date/Math.random; usa `params`, helpers existentes, coordenadas relativas. Retorno esperado só código em bloco JS.
- `reviewer`: crítica concreta de sincronização, ritmo, legibilidade, contraste e bugs, breve em português.
- `planner`: decompor em passos curtos, verificáveis e ordenados com ferramenta recomendada.

## Copilot limitado (`app/api/copilot/route.js`)

- `CLASSIFY`: força uma única ação vertical/horizontal/square/split/remove/montage/captions/unsupported; pedidos ambíguos, múltiplos, condicionais ou fora do escopo de análise de fala viram unsupported. Reenquadramento faz parte da alteração de proporção.
- `FOCUS`: localizar foco estável em frames do mesmo clipe; ignorar secundários e retornar `found=false` quando foco for ambíguo/móvel.

## Direção criativa do AutoEdit (`app/api/autoedit/creative/route.js`)

Prompt exige usar somente frames anexados e IDs candidatos; não extrapolar quadros para trechos não amostrados; selecionar zoom com justificativa; graphics apenas se ajudarem a fala, sem fatos/contexto inventados; efeitos apenas do catálogo permitido e texto literal da transcrição; timings dentro do clipe; captions somente palavras faladas; português brasileiro. A saída é objeto estruturado validado e filtrado.

## Skills incluídas

As instruções operacionais completas estão nos `skills/*/SKILL.md` que acompanham o pacote. `video-editing-skill` descreve fluxo standalone com plano/aprovação/render; storyboard proíbe alterar timeline antes de aprovação; rea-video exige diferenciar observação de inferência e não editar a referência. Compare essas orientações com o runtime: uma skill Markdown pode descrever ferramentas/scripts que não existem neste repositório.

## Restrições técnicas e limites

- Prompt de sistema é instrução, não controle de fluxo infalível; agente pode não chamar ferramenta recomendada.
- JSON schemas/filters limitam formato/IDs em rotas, mas não provam que escolha seja boa nem que cliente aplique cada efeito.
- O AutoEdit determinístico é a autoridade de montagem; a etapa de modelo é direção criativa complementar/fallback.
- Nenhuma chave, valor de ambiente privado, token ou credencial foi incluído.
