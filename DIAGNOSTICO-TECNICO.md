# Diagnóstico técnico preliminar

## Resumo

O repositório contém um motor de timeline determinístico com operações estruturadas, um agente geral que pode usar ferramentas no ciclo modelo→ferramenta→modelo e um AutoEdit separado com planner determinístico, transcrição por palavra e direção criativa opcional. Não é uma arquitetura em que um único modelo observa, planeja, executa, renderiza e auto-corrige uma edição final. O AutoEdit pode aplicar cortes/motions à timeline sem invocar render Remotion; sua revisão é estrutural e não examina o MP4 final. Essa diferença de produto/expectativa é uma causa arquitetural plausível para “a IA entendeu, mas não concluiu a edição profissional”, porém requer reprodução para confirmar o sintoma concreto.

## Hipóteses priorizadas para investigação

### 1. Modelo diz que fez, estado real não confirmado

**Evidência**: `apply_ops` registra lotes bem-sucedidos e o prompt manda consultar timeline depois; o cliente não impõe programaticamente que resposta final esteja condicionada a leitura posterior. Depois de 40 passos, chamadas já aplicadas permanecem. Ferramentas podem falhar e erros retornam ao modelo.

**Hipótese**: o modelo responde a partir de intenção/contexto anterior sem uma leitura final, ou interpreta resultado de uma ferramenta parcialmente. A camada de UI pode mostrar resposta sem vincular ações confirmadas.

**Investigar**: registrar IDs de chamadas, lotes aceitos/rejeitados, `runId`, diff de estado antes/depois e chamada de `get_timeline`/`analyze_timeline` imediatamente antes da resposta final. Comparar texto final com diff, não só logs de IA.

### 2. Cortes incoerentes e captions

**Evidência**: planner usa transcript e heurísticas de sentenças/pausas/fillers/retakes, arredonda a frames e remove ranges; captions são reconstruídas a partir de palavras totalmente contidas nos intervalos retidos. A transcrição recebe chunks WAV e timestamps são deslocados pelo offset do chunk.

**Hipótese**: desalinhamento ASR, fronteira de chunk, amostragem do silêncio, frames por segundo da origem versus FPS de projeto ou word boundary podem deslocar cortes/captions. Retake similarity lexical pode remover repetição que era intencional. Config de style e thresholds podem ficar inadequados para fala/música/entrevista.

**Investigar**: fixture com ground truth por palavra, offsets e source FPS; exportar lista de cortes em frames, comparar waveform, pronunciar bordas de palavras; cobrir chunk boundaries, VFR, 24/25/29.97/60 fps e áudio sem fala.

### 3. Preto nos cortes

**Evidência**: `analyzeProject` detecta gaps temporais entre clipes e início tardio na faixa principal, não analisa conteúdo preto dentro de arquivos, decodificação nem frames do render final. AutoEdit faz assembly contínuo dos intervalos do plano.

**Hipótese**: mídia com frames pretos na origem, seek em keyframes/VFR, duração real distinta de metadata ou conversão frame/segundos pode aparecer como preto sem gap de timeline. Para timeline geral, layers/faixas e clips intencionais afetam cobertura visual.

**Investigar**: preview final e MP4 exportado com amostras em `cut - 2 frames`, `cut`, `cut + 2 frames`; classificador de luminância apenas como detector candidato, confirmar visualmente; conferir `offset`, `duration`, speed, source duration e `fps` no manifest de teste.

### 4. Dessincronização

**Evidência**: engine cria par vinculado em `assemble` para media de vídeo com áudio; análise compara início/duração/offset de links com tolerância de 1.5 frames. Export usa schema e FPS fixo, renderer serializa timeline.

**Hipótese**: desync pode vir de VFR/PTS, audio sample rate, conversion frame rounding, trims/speed em pares, clocks de player, ou ingestão do arquivo; verificação geométrica de link não mede sync perceptual.

**Investigar**: fixtures com flash/beep conhecido em diferentes rates/codecs, comparar PTS/frames e waveform do MP4 final, monitor e timeline; validar que cada transformação aplicada a um membro se propaga ao outro.

### 5. Animações ausentes

**Evidência**: gráficos dependem de pistas regex, feature flags, orçamento por minuto, existência de template e cue que sobrevive aos cortes; decisões criativas podem desativar candidatos. Efeitos E002/E003/E007 são limitados. Remotion é chamado por export separado.

**Hipótese**: nenhum cue elegível/trecho preservado, template não listado, erro criativo absorvido como fallback ou efeito omitido em `skipped`; UI pode confundir overlay de preview com render final. `applyPlan` reporta `skipped`, mas verificar sua apresentação.

**Investigar**: logar candidato → decisão → plano após validação → operation → ID resultante → componente preview → MP4. Criar casos de fala sem número/CTA, fala com cue e selected effects; testar transições e text effects.

### 6. Skills não utilizadas

**Evidência**: agente depende de tool calls para listar/ler skill; skills bundled têm default enabled; instaladas começam disabled. Skills Markdown não acionam por conta própria. A skill de vídeo faz referência a scripts que não estão no diretório bundled observado.

**Hipótese**: seleção `skillForPrompt`/descrição não mapeia frases do usuário, ou o LLM não chama ferramentas; orientação da skill promete capacidade que runtime não possui.

**Investigar**: tabela de intents→skill, telemetria de list/read/run e teste de prompts representativos. Identificar qual parte é instrução, wrapper real e script efetivamente executável.

## Plano de reprodução recomendado para a auditoria independente

1. Congelar fixture curta (10–30 s) própria/licenciada, transcript corrigido, expected cuts e um beep/flash sincronizado; registrar dimensões, VFR/CFR, FPS, codecs, sample rate.
2. Rodar planner em isolamento; salvar plan JSON e assert de ranges/ordem/frames. Repetir AutoEdit com creative disabled/erro/sucesso.
3. Capturar estado de projeto antes/depois e cada retorno `applyEngineOps`; verificar `runId`, history/revert e mismatch de plan.
4. Renderizar por Remotion e, se houver caminho alternativo, comparar ambos; medir frame preto e sync no artefato exportado, não apenas timeline.
5. Executar `analyzeProject` e `reviewEdit`, registrar findings e verificar quais warnings falham o fluxo e quais podem ser ignorados.
6. Instrumentar UI para correlacionar proposta→ação→estado atualizado→feedback final e garantir que texto de sucesso venha somente de confirmação observável.
7. Testar skills em ambiente limpo e com skills instaladas, verificando acesso, desativação, timeout e arquivos/scripts ausentes.

## Limites

Este relatório é análise estática do código versionado e testes; não executou edição com vídeo de cliente nem alegou reproduzir os sintomas. Não propõe alterações no app. Priorizar confirmação experimental antes de redesenhar arquitetura.
