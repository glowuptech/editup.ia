# Instruções para o Codex — EditUp.IA

- Ler README.md, docs/Blueprint_Editor_de_Video_IA.docx e o HTML de design/ antes de alterar escopo/layout.
- Preservar a interface aprovada: preview à direita, ocupando toda a altura; chat no centro; painel manual e código; timeline inferior compacta sob os demais painéis, não sob o preview. Interface desktop com alternativas responsivas.
- Não restringir à edição de Reels: vídeos curtos e longos, horizontal, vertical e quadrado.
- Manter timeline não destrutiva, operações validadas e undo. Nunca excluir os originais para remover uma cena. Trabalhar em frames e com identificadores estáveis, revisar diferenças e permitir aprovação das ações automáticas.
- Expansão 1: estabilizar edição local, timeline, projeto persistente e fluxo de exportação; Supabase para autenticação, banco e metadados, isolamento por workspace.
- Expansão 2: implementar Dropbox como fonte nativa de mídia, referências, brand kits e motions com integração OAuth, raízes autorizadas, fila/caching, revisão fixa e UI real de navegação; usar o adapter inicial apenas no servidor após ACL. Não mostrar sucesso fictício, não expor segredos. Referência: capítulos 12 e 13 do blueprint.
- Expansão 3: análise/transcrição, pausas, repetições/takes errados e organização de cenas; gerar propostas revisáveis e aplicar operações estruturadas, nunca execução irrestrita de código. GPT via backend e ferramentas tipadas.
- Expansão 4: Remotion para composição de motion graphics/legendas e renderização final; FFmpeg para ingestão/proxies, áudio e preparação/encoding. Jobs persistentes para longas durações.
- Expansão 5: catálogo de templates e importador versionado. Inspecionar código e dependências de packs adquiridos; verificar a licença de uso/redistribuição. Adaptar para componentes aprovados, sem executar código arbitrário não confiável no editor.
- Acrescentar testes automatizados para cada serviço; validar render em vídeos reais pequenos e longos antes de declarar as funcionalidades prontas. Não fingir conexão, exportação ou análise IA.
- Usar variáveis de ambiente e segredos server-side, nunca commitar credenciais, dados privados ou mídia de clientes; endpoints privados e autorização por recurso.

## Publicação e banco compartilhado

- A cada entrega com alterações, valide o trabalho, faça commit e publique no GitHub em `glowuptech/editup.ia` na branch `main`, salvo orientação diferente do usuário. Confira o hash remoto após o push. Preserve as mudanças de outros colaboradores, incluindo o v0.
- Informe o hash, a branch e o resultado da publicação. Liste os arquivos de migration a aplicar em ordem ou diga explicitamente que não há migration. Se o push falhar, identifique o commit como local.
- O banco é compartilhado. Todas as tabelas do aplicativo, inclusive tabelas de associação, devem se chamar `editup_<nome>`, por exemplo `editup_files` e `editup_movies`. Use esses nomes também nas consultas, referências e políticas de acesso.
- Restrinja cada migration aos objetos do EditUp. Preserve tabelas e dados de outros sistemas. Entregue os scripts para o usuário aplicar e só execute migrations no banco compartilhado com autorização explícita.
- Termine cada entrega com um microprompt pronto para copiar no v0. Use “Atualize para o commit <hash> e aplique a migração <arquivo>” ou “Atualize para o commit <hash>. Nenhuma nova migração é necessária.” Use o hash confirmado na main e, se houver várias migrações, liste os arquivos na ordem de aplicação.
