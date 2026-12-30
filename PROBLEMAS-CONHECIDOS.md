# Problemas conhecidos e lacunas observadas

Esta lista separa evidência de hipótese. “Lacuna observada” descreve o limite verificável do código; “hipótese” requer reprodução para confirmar impacto em usuários. Não foram fornecidos projetos/vídeos com os defeitos reportados, portanto não é correto declarar suas causas como reproduzidas.

## Lacunas observáveis no código

1. **Verificação automática não é validação audiovisual completa.** `reviewEdit` compara clips com plano, palavras cortadas, ausência de captions planejadas, motions fora do fim e volume de música; também incorpora `analyzeProject`. Não faz escuta, detecção visual de frames pretos entre cortes, qualidade de transcrição, legibilidade perceptual, coerência narrativa ou playback/render de validação dentro do AutoEdit.
2. **AutoEdit não renderiza Remotion ao final.** Montagem e motion entram na timeline; export é uma rota separada. “motion done” significa estágio de montagem finalizado, não arquivo MP4 validado.
3. **Aplicação parcial é possível antes da falha em uma etapa.** `applyPlan` chama engine em várias operações/lotes, pode retornar `partial: true`; cliente então faz `revertRun(runId)`. Testar se o undo realmente captura todas as mutações desse run e side effects em assets/media/track. O modelo de lote atômico não é transação longa entre passos do agente.
4. **Erros/fallback da etapa criativa.** Erros criativos podem ser transformados em nota e plano determinístico continua; UI precisa exibir notas. Com efeitos selecionados, há caminho de fallback local que pode inserir efeitos sem resposta do modelo; verificar se UX deixa claro o fallback.
5. **Auto-fix estrutural potencialmente agressivo.** `reviewAndFix` aciona `close_gaps` ao achar `gap` ou `black_start`; essa operação compacta faixas de vídeo e desloca clips vinculados. Uma lacuna pode ser intencional em projetos gerais. O AutoEdit normalmente monta sequência contínua, mas a revisão deve ser testada com estados pré-existentes e múltiplas faixas.
6. **Avisos não necessariamente bloqueiam sucesso.** `reviewEdit.ok` é falso apenas com severity `error`; `warning` pode coexistir com etapa `done`. Alguns avisos são pertinentes ao acabamento final.
7. **Sem assert de conteúdo de cada ferramenta no texto final.** Prompt exige verificação, mas o modelo pode deixar de chamar ferramentas ou dar uma conclusão genérica. O cliente retorna `appliedBatches` e eventos; não há prova independente de afirmações textuais.
8. **Plano AutoEdit determinístico pode não respeitar intenção contextual rica.** Cortes por limites de pausa, fillers/retakes e regras de estilo não equivalem a edição profissional editorial completa; pistas semânticas são regex + LLM seletivo, e candidate budget limita grafismos.
9. **Medição de IA ausente no AutoEdit.** A transcrição usa timestamps por palavra e limita chunks/payloads; não há indicação visível de WER/confiança/calibração ou etapa automatizada que corrija legendas contra escuta.
10. **Relação entre skills e runtime é parcial.** Skill `video-editing-skill` descreve scripts/referências, publicação social e capacidades que não aparecem sob `skills/video-editing/` no checkout. Skills são instruções consultadas pelo agente; carregamento depende do modelo chamar as ferramentas.
11. **Remotion não é garantido pelo fato de existir.** Export depende de rota, limites, arquivos de mídia reenviados e runtime do renderer; falhas de bundle/codec/tempo são possíveis. Código e testes não provam export correto em cada browser, codec ou mídia longa.
12. **`close_gaps` como revisão não inspeciona frames pretos internos ao próprio arquivo.** A análise de timeline olha lacuna de clipes, não conteúdo de pixels da fonte.

## Incidentes mencionados pelo solicitante, ainda não reproduzidos

- cortes mal posicionados/incoerentes;
- frames pretos entre cortes consecutivos;
- dessincronização de áudio e vídeo;
- captions incorretas/mal formatadas;
- ausência de animações Remotion;
- skills aparentemente sem efeito;
- ação narrada pelo modelo sem mudança correspondente na timeline;
- falta de autonomia para acabamento profissional.

Esses sintomas podem nascer de camadas diferentes (ASR, decisões do planner, conversão timeline, player, ingestão de codec, render exportado, ou feedback do modelo). Reproduzir com fixture pequena contendo timestamps, codecs, FPS e passos de UI é necessário antes de atribuir culpa.

## Testes disponibilizados

O ZIP inclui testes existentes associados a agent, AutoEdit, composição, edição, timeline, skills, captions e export. Eles verificam comportamento determinístico/unitário, não qualidade subjetiva, persistência de estado de produção, stress de mídia longa ou sucesso de export em infraestrutura real. Consultar `MAPEAMENTO-DE-ARQUIVOS.md` para a lista exata.
