---
name: rea-video
description: >-
  Analisa uma mídia de referência já importada no EditUp: estrutura de cenas, ritmo visual observável, elementos gráficos, texto e oportunidades de adaptação. Use quando perguntarem como um vídeo foi editado, como adaptar sua estrutura ou o que há em cada cena. Distingue observação de hipótese e não promete detectar com certeza conteúdo gerado por IA.
metadata:
  version: 1.0.0
  source: https://github.com/JuneYaooo/rea-video
  sourceLicense: Apache-2.0
---

# Análise de referência no EditUp

Esta skill adapta o fluxo de análise ao projeto aberto e às ferramentas locais do EditUp. O repositório de origem `JuneYaooo/rea-video` estava sob Apache-2.0 no commit `fc2879f92e7392311aa312bbba2fe5c1a7c30362`; nenhum script, CLI ou arquivo upstream foi copiado para esta adaptação. Não instale nem execute o CLI externo como parte deste fluxo.

## Entrada e privacidade

1. Use `get_timeline` e `list_media` para localizar a referência pelos IDs e confirmar a duração. A mídia precisa estar importada no projeto; se não estiver, peça ao usuário para importá-la.
2. Analise a referência sem adicionar, mover, cortar ou excluir seus clipes. Não envie, publique nem transcreva a mídia para um serviço externo por conta própria.
3. Use `sample_frames` em lotes de no máximo seis quadros, distribuídos entre começo, meio e fim; adicione amostras perto de mudanças visuais. Para fala, use `transcribe_media` quando a transcrição ajudar a responder. A ferramenta de transcrição não identifica, por si só, música ou efeitos sonoros.
4. Se houver mapa de cenas disponível, use seus limites como pista, não como prova. A detecção de mudança de quadro existente no EditUp é heurística e pode confundir movimento de câmera, flashes e cortes.

## Como relatar

Organize a análise como:

- **Resumo:** formato, assunto observável e arco geral, sem atribuir contexto não demonstrado.
- **Cenas:** IDs/intervalos aproximados, o que aparece nos quadros examinados, texto legível, tipo provável de plano e mudanças visuais. Diferencie quadros vistos de trechos não amostrados.
- **Ritmo e edição:** duração aproximada de planos, cortes ou mudanças detectáveis e relação com pausas/trechos transcritos. Chame de estimativa quando a amostragem não determinar o corte exato.
- **Camadas gráficas:** descreva texto e elementos realmente visíveis. Não presuma fonte, tracking, animação ou origem de asset com base em um frame isolado.
- **Adaptação:** proponha uma estrutura original para o objetivo do usuário, identificando quais exemplos, imagens ou textos próprios seriam necessários. Não reproduza logotipos, assets ou roteiro protegido sem autorização.
- **Limites e confiança:** para cada afirmação importante, marque **observado**, **inferência** ou **não verificável** e diga o que falta para aumentar a confiança.

## Alegações que exigem cautela

- Não classifique um trecho como filmagem real, IA, CGI ou animação com certeza usando apenas metadados, estilo ou poucos frames. Registre sinais visuais concretos e dê uma hipótese com baixa/média/alta confiança; se os quadros não bastarem, use **indeterminado**.
- Não afirme quem criou a música, se a voz é sintética, quais efeitos sonoros foram usados ou o BPM sem evidência acessível. A transcrição não é análise acústica.
- Não trate uma mudança grande entre dois quadros como corte confirmado; confira quadros adjacentes e movimento contínuo quando necessário.
- Não descreva cenas que não foram vistas nem converta sugestões heurísticas do mapa em fatos.

## Continuação opcional

Se o usuário quiser transformar a análise em motions, use a skill `storyboard` para propor e aprovar os quadros antes de aplicar composições. A análise de referência, por si só, nunca autoriza alterações na timeline.
