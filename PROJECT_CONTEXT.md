# Racing Analytics — contexto do projeto

## Leituras do Histórico em 17/12/2026

Aplicar `supabase/migrations/20261217140000_history_reads.sql` antes da publicação. As três RPCs somente de leitura são restritas a service_role. A ordem das colunas compactadas deve acompanhar `lib/history-data.ts`. As demais páginas mantêm suas consultas. Ver [cache](docs/CACHE.md).

## Cache e limites em 17/12/2026

Aplicar `supabase/migrations/20261217120000_analytics_cache_efficiency.sql` antes do código. As três novas RPCs são exclusivas de service_role. A reserva atômica substitui o débito posterior dos downloads da aplicação. Manter o teto de 100 MiB por dia UTC e o acesso a telemetria via `lib/telemetry-storage.ts`. Ver [cache e métricas](docs/CACHE.md) para dependências, aquecimento e retenção.

16/12/2026 — Telemetria usa telemetry_references.lap_time em segundos e time_source conforme migração 20261216160000. IBT prioriza LapLastLapTime atualizado após a linha e compatível com os cruzamentos. Para arquivos recortados, aceita o tempo da exportação a menos de 40 ms da duração observada ou a própria duração entre cruzamentos. CSV pode informar tempo de volta ou relógio de sessão. A Visão Geral, o Race Debrief e a Comparação de Carros usam os dois relógios disponíveis. compareLaps calibra os trechos por volta e estima pela velocidade só quando falta tempo. O agente preserva a duração entre cruzamentos na identidade de reenvios e mantém o tempo anterior em crossingDuration nas voltas pessoais corrigidas.

16/12/2026 — O subtítulo do mapa semanal na Visão Geral mostra a volta selecionada, o tempo estimado da referência e o delta (piloto menos referência). Usa compareLaps sem novas consultas. O saldo de ganhos da seção Curva a Curva usa a convenção inversa.

16/12/2026 — Race Debrief lista as 40 corridas mais recentes, incluindo abandonos com zero voltas. Abaixo de cinco voltas completas, exibe o resultado, o iRating, incidentes, melhor volta oficial se houver e o campo disponível. A seleção automática ainda prioriza corridas com telemetria.

16/12/2026 — WeekHistory exibe categoria, pista, bandeira com quantidade de corridas e Δ médio em uma linha por card. Nomes completos e métricas ficam no título e no rótulo acessível. A faixa permite rolagem horizontal em espaços de até 505 px.

15/12/2026 — A Visão Geral exibe o histórico da semana em uma linha de três colunas, na ordem Super Formula, GT3 e IMSA. Cada coluna agrega corrida e Δ médio de iRating nas pistas programadas, com média a partir de duas corridas. O grupo considera SF23, GT3 ou GTP/LMP2 conforme o calendário, sem inferir a série histórica. Funciona antes da primeira volta e ativa a seleção de telemetria com atividade.

14/12/2026 — A telemetria ativa, o plano e a comparação seguem a temporada do calendário oficial até a Semana 13 inclusive. Testes não entram em resultados de corrida ou iRating. Na semana de testes, a comparação começa pelas pistas mais recentes com pelo menos dois carros elegíveis nessa semana. As demais usam a temporada inteira e o histórico continua selecionável. A temporada nova abre mesmo sem voltas. Cache compartilhado sob demanda conforme docs/CACHE.md.

14/12/2026 — Cache de arquivos da temporada ativa no servidor, compartilhado pela Visão Geral, Comparação de Carros, Race Debrief, perfil de pilotagem e Local Coach. A versão da referência é identificada pelo horário de envio. Os resultados históricos continuam acessíveis, com prioridade menor na retenção. Limites, virada e exceções em docs/CACHE.md.

14/12/2026 — Filtros da Visão Geral, Deep Dive e Setup Lab, inclusive painéis internos, compartilham SelectPill com ícone, rótulo visível e select nativo. O estilo comum está em app/night-grid-filters.css. Grupos de botões preservam a troca direta de opção. Abaixo de 1551 px o cabeçalho mantém o avatar e oculta o nome para caber na janela.

14/12/2026 — Deep Dive usa destaque sem sublinhado e filtros responsivos com rótulos. A abertura da comparação consulta a lista e inclui os dados compactos da primeira pista quando disponíveis no cache compartilhado. Em falta, os filtros aparecem antes do cálculo. Os traços individuais continuam separados e sob demanda.

16/12/2026 — Resultado vs Esperado soma, por licença e temporada, o Δ real de iRating menos o Δ estimado pela fórmula comunitária para a posição por iRating pré-corrida na classe. Inclui saídas sem volta completa quando há mudança de iRating. As barras mostram a diferença das últimas 12 corridas calculáveis.

11/12/2026 — A preparação após publicação e após escritas usa a lista compartilhada de cinco rotas de metadados. A varredura de comparações, relatórios e debriefs consumia leituras de telemetria em segundo plano. Comparação sob demanda indica bloqueio diário sem persistir respostas parciais e exibe o filtro mesmo com uma única semana.

Em 11/12/2026, a telemetria e setups IBT da semana 13 passaram a ser associados à temporada anterior para permitir ingestão e comparação; o filtro da Comparação de Carros apresenta a semana 13, e treinos continuam sem contar como corridas. A temporada 2027 S1 começa em 15/12/2026 00:00 UTC, conforme as notas oficiais de lançamento da iRacing (https://support.iracing.com/support/solutions/articles/31000180089-2027-season-1-initial-release-notes-2026-12-08-01-); o ID 36 consta em `v_season_calendar`.

Comparação de carros não é pré-aquecida em segundo plano: sua verificação de voltas históricas pode consumir o orçamento diário do Storage. Verificações GPS limitam leituras simultâneas; na Semana Ativa, falha de leitura não é descrita como upload ausente.

O assistente de setups continua chamadas de ferramentas pela Responses API usando o identificador da resposta anterior, preservando o contexto de raciocínio. Os mapas locais de trechos iniciam em escala 1 para manter o traçado selecionado enquadrado; zoom manual continua disponível.

Atualização de 03/12/2026: referências IBT com setup de corrida versionado (por exemplo, `Rv2`) são elegíveis; variantes de quali como `Qv2` continuam recusadas. O agente aceita a pequena distância negativa que o iRacing pode registrar na amostra imediatamente após a linha, preservando a exigência de cruzamento observado e volta limpa. Na Visão Geral, estados de carregamento, ausência ou erro da comparação ficam visíveis junto ao mapa.

## Frescor de resultados após ingestão — 21/10/2026
- Corrigida distribuição do orçamento persistente: 64 atualizações reservadas para resultados/referências, 128 normais, com empréstimo das vagas normais livres e teto total de 192/dia intacto. Telemetria frequente não consome a reserva de resultados.
- Aquecimento elimina versões obsoletas e respostas ainda frescas da seleção; prioriza overview/semana/corrida/report. Status e overview no navegador revalidam leituras com cache ao voltar do simulador e enquanto visíveis (120s), sem executar sync externo.
- Evidência: quatro corridas de 21/10 confirmadas no Supabase (duas SF23/Spa, duas Aston GT3/Mugello). A última Mugello aguardou a cota diária de 10 MiB do agente e foi enviada automaticamente no reset UTC; cota preservada. Ver docs/CACHE.md e continuidade para validação PRD.
- Reserva das telas atuais protegida também de seletores históricos. Durante lote de ingestão, snapshots avançam como STALE quando invalidados durante cálculo, sem republicar fresh nem retroceder a geração. Permissão server-only do contador de downloads de telemetria restaurada para preservar a medição de consumo.

## Cache persistente e latência — 16/10/2026
- Continuação da base de cache 54535d6: respostas analíticas pré-calculadas em Supabase (`analytics_response_cache`), servidas por `lib/durable-cache.ts`, sobrevivem a publicação/evicção da CDN. Atualização em segundo plano com lease, invalidação por tag com barreira contra cálculos anteriores à escrita, preparação limitada após sync e script explícito de preparação/medição de seletores reais (`scripts/warm-analytics.mjs`).
- Contratos, limites e operação: `docs/CACHE.md`. Limites novos: 512 variantes/64 MiB, 128 atualizações normais + 64 reservadas para escritas/dia, sem novo cron; cotas existentes intactas. Setup inventory/library permanecem privados e conversa não entra nesse cache. Semana oficial limita validade.
- Meta: até 3s nas superfícies preparadas, inclusive navegador novo. Uma combinação ainda não preparada precisa de cálculo inicial; tempos e abrangência devem ser registrados na continuidade após validação PRD, sem afirmar garantia absoluta de rede.

## Histórico largo e referências para Race — 14/10/2026
- Histórico de ritmo do Campo da corrida usa toda a largura disponível, altura 180 px e ResizeObserver para preservar proporções/pontos em desktop e mobile.
- Regra explicitada pelo usuário: referências são de Race; Test Drive com setup Race também é permitido, Qualify não. Agente filtra por sessão real e identificação do arquivo; Test Drive sem identificação requer declaração local reference-race.json. Servidor valida referenceUse Race/sessionType e bloqueia nomes de quali nos uploads e leituras.
- Imola: referência selecionada mudou de quali para stable race (Race real, 1:21.717). Substituição está na fila prioritária: limite local de 10 MiB/dia já atingido; a renovação é à meia-noite UTC (21h em São Paulo). A referência antiga de quali deixa de ser utilizada sem excluir dados. Cotas não ampliadas.

## Telemetria nativa e referências — correção permanente de 14/10/2026
- O cron de retenção removia traces nativos sem season no garage61_payload. Retenção agora resolve a temporada pelo calendário oficial para dados nativos e preserva metadados desconhecidos; Qualify não é Race. Backfill Garage61 exclui registros nativos.
- Ingestão grava id/lapTime/clean/canViewTelemetry/season no contrato consumido pela UI; recibos lap_v2 permitem recuperar arquivos removidos. agent_commit repara somente path/payload de laps nativos com driver/carro/pista correspondentes, mantendo identidade e contagem idempotentes. Migration 20261014183044 aplicada em PRD.
- O agente procura referências também para arquivos próprios já processados: até 40 cabeçalhos recentes por hora e cinco combinações; arquivos novos/alterados invalidam o cache, sem mudança a busca repete diariamente. Modo de referência aceita sessões offline sem flexibilizar Race própria; identificação do carro só em DriverInfo. Referências manuais continuam protegidas.
- Recuperação é explícita por arquivo (--requeue-telemetry) e mantém fila/cotas atuais; não é backfill histórico no sync recorrente. CLI --scan-references recupera até 12 combinações recentes. IBTs privados não são publicados.
- Dependência agent_commit_reference (migration 20261013120000) aplicada em PRD durante a recuperação; estava ausente. Respostas de referência não cacheiam ausência; o cache de CSV usa uploaded_at para que uma substituição no mesmo caminho seja visível sem downloads repetidos da mesma versão. Resposta busy/lease aplica retry somente ao payload, sem bloquear a fila inteira.

## Prova de resultado oficial via aplicativo — 08/10/2026

O iRacing UI autenticado exportou CSV e JSON da subsessão 89199619. O JSON foi importado administrativamente em `race_results` após inspeção do schema real e comparação com a linha existente; identidade preservada, sem duplicação. Acrescentou `race_fastest_lap_time = 1:49.396`; resultado e delta +51 coincidiram com o histórico. Detalhes em `docs/IRACING_AGENTE_PROVA.md`. Isso comprova entrada oficial sem consulta ao iRStats para esta corrida; agente, endpoint recorrente, proveniência no schema e proteção contra sobrescrita pelo importador antigo continuam propostos. O tipo externo Race=6 exige conversão para o contrato interno Race=3; IDs de catálogos e posições com índice zero exigem normalização. Operação sem tomar foco não foi demonstrada.

Documento vivo para continuidade técnica. Ele consolida as decisões tomadas até 19 de agosto de 2026. Antes de implementar, confirme nomes e tipos no schema e no código atuais: parte do histórico foi construída de forma iterativa no Supabase e algumas estruturas podem ter evoluído.

## Objetivo

Racing Analytics é um dashboard pessoal, single-user e não comercial para analisar a performance de Vitor no iRacing. O produto combina visão Season × Season, evolução de iRating, atividade por carro/pista/categoria e, futuramente, resultados oficiais e coaching por telemetria.

O dashboard deve responder perguntas como:

- Como Formula Car e Sports Car evoluem entre seasons e semanas?
- Em quais séries, classes, carros e pistas o desempenho é melhor?
- Quanto iRating foi ganho ou perdido e quais corridas explicam a variação?
- Na IMSA, o desempenho é melhor de GT3, GTP ou LMP2? Dentro de GTP, com qual carro?
- Onde uma volta perde tempo para uma referência de Data Pack e qual mudança de técnica é mais útil?

## Arquitetura e responsabilidades

```text
Garage61                    iRacing /data API (futura)
sessões, voltas,            resultados oficiais, série,
setores e telemetria        grid, finish, classe, SOF, split
          \                 /
           Supabase/PostgreSQL
           histórico consolidado,
           matching e views analíticas
                    |
             Next.js/TypeScript
             Vercel + UI web
```

- **Garage61:** fonte atual para catálogo, sessões, voltas, setores, carros, pistas, histórico de rating e telemetria disponível.
- **Supabase:** banco histórico, camada de classificação, matching e views; Supabase Storage é o destino proposto para CSVs de referência.
- **Next.js/Vercel:** aplicação e rotas server-side de integração/sync. Secrets ficam em variáveis de ambiente.
- **iRacing `/data` API:** fonte futura e oficial de resultados competitivos. Não deve ser substituída por inferências frágeis do Garage61.

## Setup atual conhecido do repositório

O projeto é uma aplicação Next.js/TypeScript publicada em `https://iracing-analytics.vercel.app`, integrada ao Supabase e ao Garage61. O histórico registra rotas para catálogo, contas/perfil, rating history, laps, car groups, dashboard e sincronização, incluindo variantes de batch/backfill e rotas temporárias de debug.

Antes de mexer, inventarie `app/`, `components/`, `lib/`, migrations/SQL e scripts declarados em `package.json`. Rotas de debug devem ser tratadas como auxiliares, não como contratos públicos permanentes. Não presuma que toda rota discutida no histórico ainda exista.

Em 19/08/2026, o repositório foi inicializado para desenvolvimento versionado com Supabase CLI `2.115.0`, fixada como dependência de desenvolvimento, e passou a conter `supabase/config.toml`. A integração Supabase ↔ GitHub já foi habilitada externamente. O checkout local foi vinculado com segurança ao projeto remoto `iracing-analytics` (`lwmochpoeltioebqhwwv`, PostgreSQL 17.6) e o schema `public` existente foi exportado, sem dados ou secrets, para a migration baseline `20260819000000_remote_schema.sql`. Esse baseline foi registrado como já aplicado no histórico remoto; `supabase db push --dry-run` confirmou que não há migrations pendentes. Nenhuma alteração de schema ou dados foi aplicada durante essa preparação.

O sync do Garage61 foi desenvolvido para ser incremental e idempotente. Houve uma sincronização validada de car groups com 19 grupos, 72 associações e nenhum carro ausente. Backfills completos existem como operação excepcional; não devem rodar no caminho normal.

Em 19/08/2026 foi identificado que o botão de atualização sincronizava catálogo, estatísticas e ratings, mas não alimentava `driving_sessions`, tabela consumida pelas views do dashboard. O fluxo recorrente passou a incluir um sync incremental de sessões: ele usa a sessão mais recente como cursor, relê uma sobreposição de sete dias (limitada aos últimos 14 dias), consulta apenas pares carro+pista com atividade nesse período e consolida as voltas por identidade de evento/sessão/carro/pista antes do upsert. A janela de sete dias evita que atividade nova de uma categoria faça o cursor saltar sobre uma corrida ainda ausente de outra categoria, caso observado com McLaren GT3 em Indianapolis. O Supabase Cron agenda esse fluxo a cada hora, no minuto 7, chamando um endpoint server-side protegido por um segredo compartilhado armazenado no Supabase Vault e em `CRON_SECRET` na Vercel. Backfills continuam separados desse caminho.

## Banco: estruturas principais conhecidas

Tabelas identificadas no histórico:

- `drivers`: identidade/perfil do piloto.
- `cars` e `tracks`: catálogo normalizado do Garage61/iRacing.
- `sessions` e/ou `driving_sessions`: sessões dirigidas; `driving_sessions` é a base usada pelas views analíticas mais recentes e contém, entre outros, IDs externos, timestamps, season, carro, pista e `session_type`.
- `laps` e `lap_sectors`: voltas e setores.
- `ratings` e `rating_history`: estado e histórico de ratings; análises usam `rating_type = 'irating'` e categorias como `formula_car` e `sports_car`.
- `daily_statistics`: estatísticas agregadas por data.
- `sync_runs`: observabilidade/controle das sincronizações.
- `car_groups` e `car_group_members`: grupos/classes vindos do Garage61.
- `car_rating_categories`: classificação analítica do carro por categoria de licença/rating, com origem derivada ou manual.

Views identificadas:

- `v_season_summary`: resumo por season.
- `v_season_category_summary`: resumo de season por categoria de rating.
- `v_season_weekly_irating`: grade semanal por season/categoria, iRating e atividade para o gráfico.
- `v_historical_performance`: performance histórica agregada por dimensões como carro/pista/categoria.
- `v_race_irating_candidates`: candidatos para associação entre corridas e mudanças de iRating.

Esses nomes refletem o estado discutido. Sempre conferir definição e consumidores reais antes de alterar. Views pesadas já causaram timeout no Supabase/PostgREST; a solução adotada foi ler/agregar as bases uma vez e só então cruzar uma grade pequena de seasons × 12 semanas × 2 categorias.

## Seasons e weeks

O modelo atual considera 12 semanas regulares por season. A week é calculada por:

```text
floor((timestamp - season_start) / 7 dias) + 1
```

e deve ficar entre 1 e 12. O histórico da view semanal registrou:

| ID | Season | Início UTC |
|---|---|---|
| 31 | 2025 Season 4 | 2025-09-16 00:00 |
| 32 | 2026 Season 1 | 2025-12-16 00:00 |
| 33 | 2026 Season 2 | 2026-03-17 00:00 |
| 34 | 2026 Season 3 | 2026-06-16 00:00 |

Essas datas estavam codificadas na view discutida. Ao adicionar seasons, preferir uma dimensão/tabela de calendário validada contra a fonte oficial em vez de espalhar datas hardcoded.

Em 16/09/2026, a dimensão passou a ser efetiva: `season_calendars` guarda a identidade, o início UTC e metadados do arquivo; `season_week_contexts` guarda as 12 weeks dos três recortes seguidos (SF23 open, IMSA open e GT3 Challenge Fixed oficial). `v_season_calendar` agora lê essa dimensão e preserva o contrato de `season_id`, `season_name`, `season_start` consumido pelas views analíticas. A modal **Calendário** no Overview lê o PDF oficial localmente no navegador, ignora a GT3 regional, valida 36 contextos e chama a RPC atômica `import_season_calendar`; somente a grade estruturada e o SHA-256 do PDF são salvos, não o PDF. O calendário aplicado muda imediatamente os cards “Essa semana no iRacing” e, no próximo limite oficial de sete dias, o Overview. O limite continua sendo 00:00 UTC de terça-feira (21:00 de segunda-feira em Brasília), sem derivação por mês civil.

## Matching de delta de iRating

Garage61 fornece a atividade detalhada e um histórico de rating, mas não um vínculo confiável e direto entre cada resultado oficial e sua mudança de iRating. A camada atual faz associação temporal.

Regras:

1. Trabalhar apenas com Race (`session_type = 3`).
2. Separar por categoria (`formula_car` ou `sports_car`).
3. Calcular a mudança entre registros consecutivos de `rating_history` da mesma categoria.
4. Formar candidatos por proximidade temporal entre a corrida e o registro de rating.
5. Manter associação um-para-um: uma mudança não pode ser reutilizada em várias corridas.
6. Não forçar casos ambíguos; preservar confiança/diagnóstico.

Esse matching é uma aproximação. A iRacing Data API poderá fornecer `old_irating`, `new_irating` ou contexto oficial equivalente por subsession; quando validado, isso deve substituir ou ao menos auditar a associação probabilística.

Auditoria executada em 19/08/2026 pela query versionada `supabase/queries/audit_irating_matching.sql`:

- Formula Car: 166 corridas, 138 matches aceitos (83,1%), 7 sem candidato e 21 rejeitadas por conflito; 129 matches aceitos ocorreram em até 60 minutos.
- Sports Car: 197 corridas, 181 matches aceitos (91,9%), 6 sem candidato e 10 rejeitadas por conflito; 167 matches aceitos ocorreram em até 60 minutos.
- A disputa é material: 54 mudanças de Formula e 68 de Sports tinham mais de uma corrida candidata. A regra atual preservou o vínculo um-para-um ao deixar 31 corridas sem match por conflito.
- Foi encontrado um match aceito de Sports a 323,8 minutos da corrida. Ele deve ser tratado como baixa confiança em uma evolução do modelo; não aumentar cobertura forçando casos distantes ou ambíguos.

## Categoria, série, classe e carro

O modelo conceitual correto é:

```text
Categoria de rating → Série → Classe → Carro → Pista
```

- Formula Car e Sports Car são categorias de licença/rating.
- IMSA, GT Sprint e séries próprias de protótipos são séries.
- GT3, GTP e LMP2 são classes; não identificam sozinhas a série.
- O mesmo GT3 pode correr na IMSA e em uma série exclusiva de GT3; o mesmo vale para GTP e LMP2.
- `car_groups` é útil para classe, mas não deve criar/inferir série.

Classificações confirmadas incluem GT3 e GTP via grupos do Garage61 e Super Formula como Formula Car. Exceções manuais registradas no histórico:

- Dallara P217 → `sports_car`, classe LMP2.
- Mercedes-AMG W13 E Performance → `formula_car`.
- Super Formula Lights → `formula_car`.

Após essas exceções, a meta/validação discutida era classificar todas as 363 corridas então existentes. A identificação real de série permaneceu dependente de melhor metadado de evento ou da iRacing Data API; não inferir série pelo carro.

## Dashboard e direção visual

A direção aprovada é uma interface **iRacing light**: clara, esportiva e técnica, com hierarquia forte, bastante espaço, superfícies brancas/cinza-claro, texto escuro e azul/vermelho usados com parcimônia. Evitar aparência genérica de admin dashboard e excesso de cards/gradientes.

O Overview é centrado em comparação Season × Season e mantém a análise profunda fora da página principal. A navegação analítica futura deve permitir descer por Categoria → Série → Classe → Carro → Pista, sempre mostrando tamanho da amostra para evitar conclusões enganosas.

Em 20/08/2026 o Overview foi reduzido aos quatro KPIs principais: iRating e vitórias para Formula e Sports Car. O iRating compara o valor atual com o encerramento da mesma week da season anterior. Abaixo, um seletor único de categoria controla o gráfico de área e um scatter de corridas da season atual (duração da sessão × delta associado), sempre com `session_type = 3`. A tabela final lista todas as corridas; série, grid e chegada permanecem explicitamente ausentes quando o Garage61 não fornece esses campos, sem inferência. O primeiro ranking por pista é fixo em Formula; GT3 e IMSA preservam seus próprios recortes Sports Car.

O comparador de setup permite selecionar livremente quaisquer dois setups do mesmo carro+pista. As explicações passaram a descrever direção e compromisso de mudanças conhecidas, como brake bias e asas, para alimentar o raciocínio da subaba Engenheiro. A telemetria identifica curvas pela sequência de zonas de frenagem detectadas; quando não há zona próxima, mantém o rótulo de trecho em vez de inventar um nome oficial.

### KPIs

O conjunto discutido inclui, por Formula Car e Sports Car:

- delta de iRating da season atual;
- comparação com a season anterior e diferença Season over Season;
- corridas/atividade;
- wins, inicialmente indisponíveis até a integração oficial.

Com iRacing `/data`, podem entrar best/average finish, average start, posições ganhas, Top 5, pódios, wins, average SOF e split. Em multiclass, win significa P1 na classe.

### Gráfico semanal de iRating

O gráfico mostra iRating absoluto/evolução por week e categoria, com contexto da atividade no tooltip. A grade de 12 weeks preserva semanas sem mudança e permite comparação entre seasons.

Em 19/08/2026, a migration `20260819010000_fix_weekly_activity_race_only.sql` corrigiu a view semanal para que `races`, `cars` e `tracks` sejam derivados exclusivamente de `session_type = 3`. A validação antes/depois no endpoint de produção confirmou a remoção de atividade de Practice, incluindo uma semana que antes mostrava carros e pista apesar de `races = 0`, sem alterar as contagens de corrida.

Como evolução futura, a atividade exibida pode ser ainda mais restrita às corridas efetivamente associadas ao movimento de rating; até essa associação ser confiável, nunca incluir Practice/Qualifying.

## Telemetria da semana ativa

O dashboard olha a season; a telemetria olha o trabalho da semana vigente.

### Fluxo definido

- Uma seção `ACTIVE WEEK TELEMETRY` lista automaticamente combinações distintas de **carro + pista** encontradas na atividade da semana.
- O seletor troca todo o contexto. Em uma semana com apenas Super Formula em Monza, ele funciona quase como label; em semanas com duas categorias, alterna telemetria, melhor volta, referência e análise.
- **Sua telemetria:** pré-carregada automaticamente do Garage61 para o par selecionado e a semana vigente.
- **Referência:** upload manual do arquivo de telemetria fornecido pelo Data Pack. Não é necessário integrar o Data Pack ao Garage61.
- O upload deve detectar/validar carro e pista quando possível. Na ausência de metadados suficientes, usar o par selecionado e pedir confirmação.
- Primeira versão: uma referência ativa por carro+pista, persistida para reutilização futura. CSV original no Supabase Storage; metadados e, se útil, formato normalizado no banco.

Em 19/08/2026 foi implementada a primeira fatia funcional da telemetria própria. O dashboard identifica os pares carro+pista presentes em `driving_sessions` dentro dos limites da week vigente, consulta as voltas desse par no Garage61 e seleciona a melhor volta limpa com telemetria disponível. O seletor usa o rótulo concatenado `Carro — Pista`; com um único par ele fica desabilitado e atua como identificação do contexto. Ao trocar o par, o CSV é pré-carregado pela rota server-side existente e os canais reconhecidos de velocidade, acelerador e freio são desenhados por distância. O token do Garage61 permanece somente no servidor. Esta implementação não persiste nem reimporta voltas e não altera o sync incremental.

O upload e a persistência de referência de Data Pack, normalização comparativa, delta e coaching continuam como roadmap; não fazem parte desta primeira fatia.

Em seguida foi implementado o upload de uma referência CSV ativa por driver+carro+pista. O arquivo original é validado server-side, limitado a 10 MB, salvo em bucket privado `telemetry-references` e descrito em `telemetry_references`; somente a service role acessa tabela e objeto. Um novo upload substitui de forma idempotente a referência do mesmo contexto. A UI recupera essa referência automaticamente ao trocar o seletor.

A comparação inicial interpola as duas voltas em uma grade comum de distância, sobrepõe velocidade e usa a integral inversa da velocidade, calibrada pelo tempo real da volta própria, para estimar tempo/gap da referência e perdas por décimos da pista. Os insights destacam até três segmentos e cruzam diferença de velocidade, freio e acelerador. Esses ganhos são estimativas: combustível, setup, clima e aderência precisam ser considerados antes de transformar o achado em recomendação de pilotagem. Identificação por curva e coaching contextual mais profundo continuam no roadmap.

O upload também aceita arquivos binários `.ibt` nativos do iRacing. Como esses arquivos podem superar 100 MB e conter uma sessão inteira, a aplicação os decodifica localmente no navegador, valida o cabeçalho/canais, elimina voltas incompletas ou com passagem pelos boxes e extrai a volta completa mais rápida. Somente um CSV normalizado e reduzido dessa volta é enviado ao servidor; o IBT original não sai do computador e não fica armazenado. A seleção automática por enquanto não usa incident flags, combustível ou condição de pista para decidir a volta de referência, limitações que devem ser consideradas na análise.

A análise detalhada passou a viver em `/telemetry`, mantendo o overview como porta de entrada. Os gráficos sincronizados cobrem velocidade, throttle, brake, steering, RPM e marcha, com tooltip das duas voltas em qualquer posição; a normalização preserva ainda clutch, aceleração lateral/longitudinal, yaw/yaw rate, latitude/longitude e estados ABS/DRS quando presentes nas duas fontes. O relatório divide a pista em segmentos de 5%, estima ganho e distância em metros quando GPS permite, compara pontos de frenagem, retomada, volante, marcha, RPM e aceleração lateral e lista métricas que sustentam cada hipótese. Não transformar correlação isolada em instrução categórica de pilotagem.

O overview foi refinado para menor peso tipográfico e densidade visual mais próxima da UI do simulador. Rankings passaram a exibir Top 5 gains e Top 5 drops, com ícones de contexto e bandeiras conhecidas por pista. O logo oficial do iRacing não foi incorporado: a página de suporte da empresa exige permissão/licença escrita para uso; preservar marca própria até existir autorização.

Após revisão visual, gains e drops voltaram a compartilhar um único ranking horizontal divergente: zero no centro, perdas à esquerda e ganhos à direita, mantendo cinco extremos de cada lado. A iconografia usa componentes SVG da biblioteca aberta Lucide e bandeiras raster pequenas do FlagCDN para países reconhecidos; quando o país não é mapeado, usa um ícone de localização.

Os insights de telemetria aparecem antes dos traços. Latitude/longitude da volta própria geram um mapa local do traçado sem depender de um endpoint externo do Garage61. Cada insight é selecionável e destaca seu segmento de 5% no mapa e sobre todos os gráficos; se o CSV não tiver GPS, o destaque nos gráficos continua sendo o fallback obrigatório.

O workspace detalhado posiciona o mapa GPS ao lado da pilha de inputs e sincroniza a posição também durante hover, aproximando o modelo mental do Garage61 sem copiar sua interface. Os insights usam frases diretas de perda estimada, causa observada e teste recomendado. Rankings permitem quebra de linha e separam amostra da barra; a inferência de país inclui circuitos norte-americanos e latino-americanos comuns. Logos de fabricantes reconhecidos vêm do CDN versionado/aberto Simple Icons, com fallback Lucide.

A fonte do produto passou a ser Manrope auto-hospedada via Fontsource. O gráfico semanal foi compactado e ganhou preenchimento de área. KPIs foram centralizados, receberam acento por categoria e ícones distintos para Formula, Sports e wins, mantendo a identidade própria.

Em 19/08/2026, a regra da Super Formula SF23 passou a preferir explicitamente a melhor volta limpa de `Qualifying` (`session_type = 2`) na semana ativa, com fallback para a melhor volta limpa geral somente quando não houver volta classificatória. A inspeção de um IBT real confirmou os canais `PushToPass`, `P2P_Status` e `P2P_Count`; o conversor browser-side agora os preserva e o tooltip os exibe quando presentes. O CSV exportado pelo Garage61 observado não continha esses canais, portanto não se deve inferir P2P em voltas próprias vindas apenas desse CSV.

O histórico real contém `safety_rating` para Formula Car e Sports Car. O overview passou a substituir wins indisponíveis por Safety Rating, usando `rating_display` para o card (por exemplo, licença + valor) e o valor decimal do display para a série semanal. A página mostra iRating e Safety Rating lado a lado; mudanças de classe/licença devem ser interpretadas junto do prefixo do card, pois a curva representa o componente decimal do SR.

A navegação principal agora expõe Overview, Telemetria e Setup. `/setup` introduz as subáreas Gerador de setup e Engenheiro, populadas pelo carro+pista da season. O Gerador aceita um `.sto` fixed e um comercial do mesmo contexto, decodifica seus parâmetros reais e apresenta a comparação campo a campo com uma explicação técnica do efeito provável. A regravação de `.sto` e recomendações por IA continuam bloqueadas até existir um encoder validado e um provedor de IA exclusivamente server-side. Nunca inventar parâmetros nem gerar binário incompatível; setups comerciais devem permanecer privados e dentro da licença de uso do comprador.

Os `.sto` possuem uma seção criptografada que não pode ser interpretada diretamente pela aplicação. O SetupDelta foi retirado e não participa mais do fluxo. O Garage61, porém, mantém os parâmetros já decodificados dos setups efetivamente usados nas sessões que o usuário pode visualizar. Esses parâmetros são importados para `setup_files.decoded_params` e o payload de origem fica no bucket privado; nenhum arquivo comercial é publicado ou enviado a outro decodificador.

Em 20/08/2026 foi concluído o primeiro backfill autenticado da 2026 Season 3. As 89 corridas armazenadas em `driving_sessions` foram cruzadas por `garage61_event_id` com o evento correspondente no Garage61. Foram observados 260 usos de setup e consolidados 67 setups lógicos por carro+pista+nome: 28 fixed e 39 comerciais, cobrindo Super Formula SF23, Ferrari 499P, Acura ARX-06 e os GT3 McLaren 720S EVO, Ferrari 296 e Ford Mustang. O importador persiste os parâmetros normalizados, tipo, evento/run de origem e cópia JSON privada. Reexecuções são idempotentes pela chave existente `driver_id,season_id,car_id,track_id,filename`.

Em 20/08/2026, a biblioteca local do PC foi inventariada: existem 2.941 `.sto` no total, dos quais 282 pertencem à pasta `26S3`. O importador versionado adiciona somente esses arquivos e o `-Current-` dos sete carros envolvidos, totalizando 289 objetos no bucket privado `private-setups`, além de um manifesto sem conteúdo decodificado. A UI do Setup Lab mostra o catálogo agrupado por carro, fornecedor e pista inferida. Setups comerciais nunca devem ser publicados. Os setups padrão internos do iRacing não existem como arquivos soltos na instalação; ficam empacotados no simulador, mas os parâmetros fixed usados aparecem no histórico autenticado do Garage61.

O endpoint server-side anteriormente usado no SetupDelta passou a responder HTTP 410 e foi removido do comparador. A comparação fixed × open/comercial agora funciona somente com parâmetros já capturados pelo Garage61; uploads `.sto` sem parâmetros associados permanecem armazenados, mas a UI informa que é necessário usar o setup em uma sessão registrada antes de compará-lo.

O Setup Lab inventaria todos os pares carro+pista com corridas (`session_type = 3`) na season atual, não apenas a semana ativa. Os seletores separam fixed de open/comercial e usam diretamente os registros que possuem `decoded_params`, sem consentimento para serviço externo. Uploads manuais continuam limitados a 5 MB, armazenados no bucket privado `private-setups` e catalogados em `setup_files`; somente rotas server-side com service role acessam objetos e metadados.

A subaba Engenheiro usa o mesmo cofre: anexar um `.sto` executa o upload, seleciona o arquivo como setup ativo e libera a geração de um plano preliminar baseado no feedback de entrada/meio/saída. As recomendações são regras conservadoras de teste A/B, explicam efeito e telemetria a validar e nunca afirmam ter regravado o binário. A edição automática do `.sto` e a análise autônoma sem feedback continuam dependentes de um parser validado para o formato e de integração server-side com telemetria/referência; não esconder essa limitação atrás de um botão inerte.

Modos considerados para a telemetria própria: melhor volta limpa como padrão, média das cinco melhores e race pace. Não comparar voltas incompatíveis sem expor diferenças relevantes de combustível/setup/condição.

### Proposta de análise detalhada

Normalizar as voltas por distância de pista e calcular:

- tempo total e delta acumulado;
- setores/minissetores e maiores perdas;
- velocidade, brake, throttle, steering, gear e RPM;
- pontos de frenagem e retomada, entry/minimum/exit speed e full throttle;
- linha/posição lateral quando os canais disponíveis permitirem;
- visão por curva e ranking das maiores oportunidades.

A saída deve gerar coaching contextual, não instruções simplistas. Exemplo: frear antes pode ser correto se permitir maior velocidade mínima e retomada mais cedo; não recomendar apenas “frear X metros mais tarde” sem analisar o conjunto.

A página detalhada proposta mostra seleção carro+pista, estado do sync Garage61, referência ativa/substituição, melhor volta, gap, gráfico de delta, maiores oportunidades e análise por curva. Isso é roadmap, não deve ser descrito como já implementado sem confirmação no código.

## Resultados oficiais e wins

Simon, do Garage61, confirmou que resultados dos eventos não são armazenados. Os dados de Live Timing são temporários e não podem ser recuperados; persistir todo esse volume teria custo alto. A recomendação dele foi usar a iRacing `/data` API.

Decisão: não tentar reconstruir wins históricos pelo endpoint interno de Live Timing. Garage61 continua sendo a fonte de telemetria/voltas; resultados, posição e wins vêm de evidência oficial do iRacing.

Em 20/08/2026 foi criada a tabela `official_series_results`, que preserva snapshots auditáveis por piloto, season, categoria de rating e série. O overview passou a mostrar wins de Formula e SportsCar para a season atual e anterior, além do detalhamento de largadas e vitórias por série. A primeira carga foi validada diretamente em Series Standings e Results Archive para 2026 S3/S2. O total confirmado é 36 vitórias de Formula (20 em S3 e 16 em S2, incluindo uma vitória de Super Formula Lights Fixed na semana 11) e 3 de SportsCar (2 em S3 e 1 em S2).

Esse snapshot remove a necessidade de consultar o site em cada abertura do painel, mas não deve ser descrito como sincronização automática completa. O refresh recorrente continuará pendente até existir OAuth oficial do iRacing; nessa etapa, a rota de sync deverá atualizar a mesma tabela incrementalmente e armazenar resultados individuais/deduplicados. Não automatizar scraping de sessão autenticada do navegador no Vercel nem armazenar cookies/senhas. Para correções pontuais antes do OAuth, atualizar apenas com evidência do Results Archive/Series Standings e registrar `captured_at`/`source`.

Em 25/08/2026 o botão manual `Atualizar dados` passou a não chamar mais o iRStats pelo servidor, pois esse caminho é bloqueado por Cloudflare fora de um navegador real. O botão abre Garage61 e iRStats em abas separadas, sincroniza Garage61/Supabase via rotas server-side (`sync/all`, `sync/incremental`, `sync/rating-history`) e deixa o iRStats para o importador browser-side. O script público `public/irstats-import.js` mantém `window.__iisState` para acompanhamento e, por padrão pós-backfill completo, faz sync incremental: consulta os IDs já presentes em `race_results`, percorre as páginas mais recentes e para ao encontrar uma página sem corridas novas. Para auditoria de lacunas históricas, `localStorage.iis_full_scan = "true"` reativa a varredura completa limitada.

Com o histórico completo de `race_results`, os rankings de performance por pista/carro passaram a destacar a média de Δ iRating por corrida como métrica principal. O Δ total permanece como KPI secundário e a lógica visual de Top 5 ganhos / Top 5 perdas segue separando extremos positivos e negativos.

Também em 25/08/2026, a abertura do iRStats pelo botão foi ajustada para usar o `href` nativo do controle, reduzindo bloqueio de popup. A telemetria detalhada foi reorganizada para privilegiar legibilidade: mapa principal do traçado em linha própria e maior, hover map ampliado, gráfico de ritmo ocupando a largura disponível, análise por curva em linhas com mapa maior e consistência por setor desenhada no traçado da pista por cor. O diff de setup passou a identificar explicitamente Setup A e Setup B e reduziu a densidade visual do texto explicativo.

Em 26/08/2026, o fluxo manual de importação passou a abrir uma única aba nomeada para cada fonte. Os bookmarklets de Garage61 e iRStats notificam a janela do Analytics ao concluir, exibem contagens incrementais (inclusive “sem novidades”) e fecham somente a aba que foi aberta pelo painel. O browser não permite que o Analytics execute JavaScript dentro de `garage61.net` ou `irstats.com`; portanto a execução do bookmarklet/futuro userscript continua sendo necessariamente dentro de cada origem. Não alegar automação de um clique até existir uma extensão/userscript instalado que faça essa ponte.

Na mesma mudança, `race_results.category` passou a aceitar `road`. A carteira ROAD não entra nos KPIs, nas séries temporais ou no matching de iRating de Formula/Sports; seus deltas iRStats entram apenas em `v_historical_performance`, permitindo que histórico de GT3, IMSA e SF23 de outra carteira complemente os recortes de contexto. Rankings agora exigem no mínimo duas corridas. Os mapas de telemetria usam projeção local com correção de longitude por latitude e escala única, para não deformar o traçado GPS; os setores mostram IDEAL, MELHOR VOLTA e um delta que soma exatamente ao gap mostrado no cabeçalho.

Em 26/08/2026 o launcher foi ajustado novamente: iRStats abre pela navegação nativa do link (mais confiável que uma segunda janela programática) e Garage61 permanece como a única popup. O mapa geral de Track Position foi removido do workspace; o painel ao lado dos inputs desenha somente a janela sob o hover, incluindo os dois traços. O mesmo recorte local é usado em cada card de curva. A detecção de curvas do debrief passou a preferir curvatura do GPS, com fallback à aceleração lateral; isso evita numerar como Curva 1 a primeira zona de frenagem detectada depois de curvas suaves. O cache é versionado para recomputar debriefs anteriores. O bookmarklet iRStats faz uma auditoria completa única após a atualização de parser ROAD e só então volta ao modo incremental.

Na verificação posterior do banco em 26/08/2026 havia 1.138 `race_results` (550 Formula, 588 Sports e 0 Road). Portanto o schema e a view já aceitam Road, mas a auditoria browser-side ainda precisa de uma execução completa para trazer as corridas históricas que o parser anterior rejeitava. Não apresentar os rankings atuais como se já contivessem essa carteira até que a contagem Road seja maior que zero. A programação conhecida da 2026 S3 W11 foi registrada explicitamente para os cards semanais: Algarve/Super Formula 23, Road Atlanta/IMSA e Red Bull Ring/GT3; não inferir calendário de corridas a partir da atividade já realizada.

Em 27/08/2026, após a execução validada da ponte do Chrome, `race_results` passou a conter 553 Formula, 590 Sports e 186 Road. A carteira Road agora participa dos rankings de contexto e os KPIs de iRating priorizam a última linha exata de `v_race_results_irating`, evitando esperar a próxima coleta do histórico do Garage61. A seleção de telemetria da semana parte das sessões Garage61 de Race/Qualifying/Practice: usa a melhor volta de Race quando ela existe, ou a melhor Practice quando ainda não há corrida; Super Formula exclui voltas de Race sinalizadas com P2P. A migration `20260827000000_track_garage61_setup_events.sql` registra o evento de origem no setup importado para que, após a primeira execução de transição, o importador browser-side pule eventos já processados.

Em 26/08/2026 foi adicionada a extensão local Chrome `chrome-extension/`, necessária porque uma página no domínio do Analytics não pode executar o importador dentro de `irstats.com` ou `garage61.net`. Depois de carregada uma vez em `chrome://extensions`, ela recebe o clique de Atualizar dados, abre ambas as abas com o marcador de sync, injeta os importadores já versionados no app e fecha cada aba quando a origem confirma a conclusão. As chaves continuam solicitadas e guardadas somente no `localStorage` de cada origem. Enquanto `race_results` tiver zero linhas `road`, o importador força uma auditoria histórica completa, independentemente de um marcador local antigo.

Na revisão seguinte, o carregamento remoto por tag `<script>` foi substituído por execução dos importadores empacotados na própria extensão, via `chrome.scripting.executeScript` no mundo principal da aba. Isso evita bloqueio por Content Security Policy de iRStats/Garage61. Após atualizar a extensão local, é preciso usar o botão Recarregar em `chrome://extensions` antes de disparar um novo sync.

Em 27/08/2026, a comparação de telemetria voltou ao modelo solicitado: uma linha base mais grossa para a pista e duas linhas finas contínuas/tracejadas para a volta do piloto e a referência. O mapa geral de oportunidades foi removido porque não fazia parte do fluxo de análise. Os recortes de hover e popup preservam a proporção geográfica (sem esticar eixos) e incluem contexto de entrada/saída; o gráfico focalizado ganhou altura para não cortar o volante. A telemetria semanal agora pagina voltas do Garage61 em vez de assumir que a primeira página contém toda a semana. Para SF23, flags explícitas de P2P são excluídas e, quando o Garage61 não envia o canal, somente um outlier de tempo claramente incompatível é excluído de forma conservadora. Referências CSV/IBT que indicam P2P ativo são recusadas; o leitor IBT escolhe a melhor volta completa sem P2P. O cache de debrief foi elevado para a versão 3 e aceita as duas formas observadas de identificador de evento do Garage61.

## Atualização consolidada - 03/09/2026

O período de 28/08 a 03/09 consolidou a aplicação em torno de duas fontes com responsabilidades distintas: iRStats é a fonte de resultados/season/iRating e Garage61 é a fonte de sessões, voltas, setups e telemetria sincronizada para o Supabase. A interface de Telemetria passou a ler o banco primeiro; não refazer consultas Garage61 a cada abertura do painel. iRStats continua inacessível de forma confiável a partir do Vercel/GitHub Actions por Cloudflare, portanto o importador incremental no navegador é o caminho suportado.

O requisito de extensão Chrome foi removido. O caminho suportado em desktop e mobile é o bookmarklet exposto na UI, que executa no domínio de cada origem. Setups Garage61 são pesquisados em Practice e Race e o controle durável de checagem impede recontar eventos sem alterações. O cron de sync foi ajustado ao limite do plano Vercel Hobby: uma execução diária às 09:00 UTC, não horária.

Os mapas passaram a usar limites reais OSM servidos por `public/track-boundaries.json` para 46 das 47 pistas corridas, com escolha do componente conectado correto, zoom ao cursor e pan por arraste. Linhas e recortes de curvas preservam escala/proporção e rejeitam voltas cujo GPS não cobre a distância real. A detecção de curvas prefere mudança de rumo no GPS; as referências de nomes são verificadas em `lib/track-corners.ts`, sem inventar nomes ausentes.

O comparador de carros ganhou filtros Season -> pista -> classe/carro, separação GT3/GTP/LMP2, mapa setorizado, análise por curva e widget focalizado sincronizado. A seleção/paginação de voltas foi endurecida contra o limite padrão de 1.000 linhas, `clean` inconsistente e tempos impossíveis. O Meu Debrief usa voltas concluídas de corrida, não duração crua de sessão, e seus minimapas usam o recorte real da curva.

O iRating do Overview é exclusivamente derivado de iRStats e de `v_race_results_irating`. A âncora deve ser um snapshot Garage61 confirmado estável em seu próprio `recorded_at`; a correção de atraso recente é aplicada no código e limitada a dois dias. Não usar `MAX()` nem heurísticas amplas que escondam perdas reais. Sem valor novo em uma week, carregar o último iRating conhecido.

Uma referência operacional mais curta e atualizada está em `CLAUDE.md`; o inventário de dados completo está em `docs/DATA_ARCHITECTURE.md`. `PROJECT_CONTEXT.md` preserva o histórico detalhado anterior e esta seção o atualiza sem apagar evidências das decisões passadas.

## iRacing Data API e OAuth

Roadmap previsto:

1. Registrar o Racing Analytics como cliente OAuth confidencial, pessoal, single-user e read-only.
2. Implementar Authorization Code Flow com callback server-side; nunca armazenar senha do iRacing.
3. Guardar access/refresh tokens de forma segura e renová-los server-side.
4. Testar identidade do membro e depois `results/search_series` para uma única season/categoria, filtrando `cust_id`, oficial e Race.
5. Buscar o resultado completo por `subsession_id` com `results/get`.
6. Criar/validar `race_results` com season/série/week, classe/carro/pista, SOF/split, grid/finish, incidentes, voltas e delta de iRating.
7. Validar S3 antes de expandir; fazer backfill histórico em janelas limitadas (o planejamento considerou blocos de até 90 dias), com deduplicação e checkpoint incremental.
8. Enriquecer KPIs e análises por série/classe/carro; depois ligar resultado oficial à telemetria Garage61 da mesma corrida.

Endpoints complementares considerados: event log, lap chart, lap data e season results. Só implementá-los quando uma necessidade de produto justificar.

### Estado do registro OAuth em 19/08/2026

A criação pública de novos OAuth Client IDs estava temporariamente pausada segundo a documentação consultada na conversa. Foi redigido um pedido ao suporte para uma aplicação:

- nome: Racing Analytics;
- tipo: web app pessoal/não comercial, single-user e read-only;
- produção: `https://iracing-analytics.vercel.app`;
- redirect proposto: `https://iracing-analytics.vercel.app/api/iracing/callback`;
- fluxo: Authorization Code;
- finalidade: analisar os próprios resultados oficiais.

O estado conhecido é **aguardando disponibilidade/exceção/resposta de registro**; não há Client ID/Secret confirmado no contexto. Revalidar a documentação oficial e a resposta do suporte antes de implementar. Não reutilizar credenciais de outro aplicativo.

## Próximos passos priorizados

1. Abrir o repositório real, conferir branch/status, `package.json`, schema/migrations, rotas e contrato atual das views; alinhar este documento ao código se houver divergência.
2. Manter os snapshots de wins auditáveis e acompanhar o registro OAuth do iRacing para automatizar o refresh.
3. Quando houver credenciais, implementar OAuth isoladamente e provar o fluxo com uma season pequena antes de criar backfill.
4. Modelar `race_results` somente após observar payloads reais; então adicionar wins e métricas oficiais à UI.
5. Construir a primeira versão de Active Week Telemetry: seletor carro+pista, telemetria Garage61, upload/validação/persistência de uma referência.
6. Implementar normalização por distância e MVP de comparação (delta, speed, brake, throttle e maiores perdas), evoluindo depois para coaching por curva.
7. A cada decisão ou mudança de schema/arquitetura, atualizar este arquivo no mesmo diff.


## DMAIC reports and controlled telemetry backfill (05/09/2026)

## Transparência operacional e rate limit (10/09/2026)

- Telemetry Lab e Setup Lab passam a expor estado de fonte em leitura: último sync útil do Garage61, última importação iRStats para resultados e última importação Garage61 para setups. Quando a tentativa mais recente do Garage61 falha, a interface avisa que os dados exibidos continuam sendo o último sync válido; não inventa sucesso.
- `garage61Get` respeita uma única espera de retry diante de HTTP 429, limitada a 60 segundos. O sync permanece incremental e limitado; não transforma rate limit em loops ou backfill. Antes de iniciar um novo `laps_incremental`, execuções `running` há mais de 15 minutos são registradas como erro recuperável, pois a rota tem teto de cinco minutos e uma linha presa indicaria timeout/interrupção.

## Ponte Garage61 no botão principal (14/09/2026)

- O botão **Atualizar dados** volta a acionar a ponte local do Chrome quando ela estiver instalada. A ponte abre Garage61 e iRStats nas origens autenticadas e executa os importadores empacotados; esse é o caminho que materializa sessões, voltas, setores e setups novos do Garage61 sem depender do fallback server-side rate-limited.
- Sem a ponte, a interface mantém o favorito manual como fallback e declara explicitamente que ele precisa ser clicado dentro do Garage61. A abertura simples de `garage61.net/app` não é uma importação.

## Calendário oficial 2026 S4 e troca de week (14/09/2026)

- A Season 4 de 2026 começa em `2026-09-15 00:00 UTC`, isto é, segunda-feira às 21:00 em `America/Sao_Paulo`. `v_season_calendar` contém a season `35`; as grades de `v_season_weekly_irating` passam a existir mesmo sem corrida registrada.
- A Overview e o Telemetry Lab calculam season/week ativa pelo calendário e pelo relógio atual, nunca pela última corrida. Assim, a virada ocorre automaticamente no reset oficial e uma Practice nova da S4 não fica presa à Week 12 da S3.
- O cache em memória da Overview é encurtado no próximo limite oficial de week; ele não pode manter uma resposta de antes das 21:00 BRT depois do reset.
- O calendário semanal S4 usado nos três cards da Overview foi validado com o PDF oficial fornecido pelo piloto: Super Formula 23, IMSA e a série oficial **GT3 Challenge Fixed by Fanatec** (não as Regional Tours). Os cards usam histórico por classe+pista e continuam exigindo duas corridas para exibir média de Δ iRating.

## Fluxo de decisão nas superfícies analíticas (10/09/2026)

- A Overview preserva KPIs e histórico, mas o bloco **Essa semana no iRacing** também funciona como entrada para a preparação: cada contexto ativo leva ao Telemetry Lab e o estado das fontes fica visível. Não inferir uma corrida a partir de Practice; o card histórico continua exigindo duas corridas para exibir média de Δ iRating.
- O Telemetry Lab expõe o critério da volta representativa: melhor volta de corrida quando existe, melhor Practice para preparação quando ainda não existe corrida e, para SF23, corrida sem P2P/Overtake. A explicação deve mostrar tipos de sessão encontrados, sem prometer uma certeza que os canais não suportem.
- O Race Debrief é progressivo: resumo, pontos fortes e foco de treino aparecem primeiro; ritmo, inputs, outliers, curva a curva e volta ideal/consistência por setor são evidência expansível. A UI sinaliza amostra robusta somente com pelo menos 10 voltas analisadas; abaixo disso, usa a etiqueta de amostra limitada.

## Integridade de mapas de Le Mans (10/09/2026)

- `Circuit des 24 Heures du Mans` possui as variantes Garage61 `95` e `195` (Historic). Ambas compartilham a geometria física completa da Sarthe já validada sob `95`; `getTrackBoundary` aplica esse alias para que nenhuma delas caia no fallback de GPS parcial. Isso se aplica ao mapa de Melhor volta vs referência e aos recortes do Meu Debrief.
- Um traçado GPS com salto de mais de 350 m é renderizado em segmentos separados nos minimapas. A lacuna permanece honesta; a interface não desenha uma diagonal falsa ligando pontos que não pertencem à mesma sequência de GPS.

## Setup Lab orientado a decisão (10/09/2026)

- A análise A/B apresenta primeiro a intenção conjunta e os maiores contribuintes já calculados pelo comparador. Os parâmetros detalhados ficam agrupados por categoria mecânica/aerodinâmica; não sugerir que uma linha isolada seja a causa completa quando há compensações em outro grupo.
- O painel Engenheiro oferece pontos de partida de comportamento (entrada, trail braking, tração e fundo em zebra), mas permanece uma coleta de sintoma: o piloto pode editar o texto antes de gerar a recomendação. Não alterar arquivos `.sto`; a validação é sempre um teste controlado no simulador e na telemetria.

## Decisão, confiança e instrumentação privada (10/09/2026)

- A Overview inicia a preparação pela semana ativa; Telemetry Lab expõe origem e critério da volta; Race Debrief revela evidência progressivamente; e os mapas usam sempre a mesma base física e os mesmos papéis de linha. Essas superfícies não devem competir por uma definição diferente de pista, referência ou volta elegível.
- Rankings de contexto continuam exigindo pelo menos duas corridas. A interface classifica a leitura como **sinal inicial** (2–3), **evidência moderada** (4–7) ou **evidência consistente** (8+); a etiqueta comunica tamanho de amostra, não causalidade.
- `ui_interaction_events` registra somente decisões discretas úteis para avaliar UX: abertura de contexto semanal/oportunidade, troca de sub-aba/contexto de telemetria, evidência aberta no debrief e uso do Setup Lab. O contexto é allow-listed (IDs de carro/pista, categoria, grupo e razão da seleção), sem telemetria, nome/conteúdo de setup, prompts livres ou qualquer dado de autenticação. A rota é same-origin, best-effort e limitada a 30 eventos por IP a cada 5 minutos.

- Overview exposes **Resumo da semana** and **Resumo da season**. They consume the same server-side report endpoint and present the investigation as DMAIC: define the performance question, state what data was measured, present evidence-backed findings, recommend a controlled single-variable test, and state what should be monitored next.
- The report must not present SoF, incident, car, track or win patterns as confirmed causes without a comparison that actually tests the hypothesis. Findings may identify a hypothesis and the exact next comparison needed.
- Raw Garage61 telemetry is stored only in Supabase Storage bucket `telemetry`, never in Vercel storage. The Supabase Free project currently has a 1 GB file-storage allowance, so the historic backfill is intentionally resumable and bounded: the authenticated Vercel cron saves at most 12 missing CSVs per run, rejects individual files above 8 MB, measures existing bucket bytes first, and stops at `TELEMETRY_BACKFILL_MAX_BYTES` (default 700 MB). This prevents a public endpoint from spending Garage61 quota or filling storage and leaves headroom for normal operation.

## Confirmed race events, cost guard-rails, allLaps scoping (08/09/2026)

- `confirmed_race_events` (migração `20260908130000`) substitui um hardcode em `lib/race-retirement-events.ts` que marcava uma corrida específica (por data literal no código) como "tow confirmado pelo piloto". Pra registrar um novo evento confirmado pelo piloto (tow, contato, falha mecânica), inserir uma linha em vez de editar código:
  ```sql
  insert into public.confirmed_race_events (driver_id, raced_at, car_name, track_name, type, note)
  values ('<driver_id>', '<timestamptz da corrida>', '<car_name exato de v_race_results_irating>', '<track_name exato>', 'tow', 'nota opcional');
  ```
  O casamento com a corrida usa carro + pista + janela de 30 min, igual ao hardcode original. `type` aceita `tow`/`contact`/`mechanical`; outro valor cai num rótulo genérico.
- Guard-rails de custo (Supabase/Vercel free tier) são permanentes -- ver CLAUDE.md "Non-negotiable rules" #7. Não remover/afrouxar sem pedido explícito do piloto.
- `lib/race-retirement-events.ts`'s `allLaps()` agora filtra por `car_id` do segmento (mesmo padrão de `telemetry-input-profile.ts`) em vez de buscar todas as voltas da season inteira -- reduz volume sem mudar resultado.
- 23/09/2026 — segundo incidente de "Cached Egress" (9,1 GB / 5 GB no ciclo 09/09–09/10). Causa: `listSeasonsAndTracks` em `app/api/telemetry/car-comparison/route.ts` baixava até 3 arquivos de telemetria por carro por pista elegível a CADA carregamento do seletor de pistas, só para checar cobertura de GPS, sem guardar o resultado (~244 MB de arquivos distintos servidos ~37×). Correção: cache permanente por volta em `lap_gps_checks` (`lib/lap-gps-check-cache.ts`); só volta sem cache baixa arquivo. Regra: nenhuma rota de listagem/seletor pode baixar telemetria sem cache persistente por `lap_id`.
- 23-24/09/2026 — teto rígido de download de telemetria: toda leitura do Storage passa por `lib/telemetry-storage.ts` (100 MB/dia, contador em `telemetry_download_usage`; acima disso a leitura é recusada). Também descomprime `.csv.gz` em todas as rotas (debrief, baselines, visualizador e comparação liam o gzip como texto e quebravam) e grava fallbacks do Garage61 sempre como `.csv.gz` (antes regravavam `.csv` e alimentavam um ciclo de recompressão). A compactação agora parte de `laps.telemetry_path` (só voltas em uso) e usa upsert. Conferir consumo: `select * from telemetry_download_usage order by day desc`.
- Pendente (precisa de autorização do piloto): ~210 objetos `.csv` órfãos no bucket `telemetry` (nenhuma volta aponta para eles). Não geram tráfego, só ocupam espaço.
- Build intermitente: `next/font/google` (Big Shoulders) falhou 2 vezes na Vercel em 23-24/09 ("Failed to find font override values"); um redeploy resolve. Se repetir, trocar por `next/font/local`.

## Redesign Night Grid — etapa 1: base visual (25/09/2026, branch `redesign-ui-b`)

- Plano e decisões fixas: `docs/redesign-plan.md`; referência visual: `docs/redesign-mockup/*.dc.html`.
- Tokens em `app/night-grid.css` com prefixo `--ng-` (paleta do plano). Os tokens antigos de `app/globals.css` ficam intactos até as telas antigas serem migradas; depois os dois conjuntos podem ser unificados. O tema claro (`ThemeToggle`, `data-theme="light"`) tem uma tradução provisória dos tokens `--ng-`, não desenhada no mockup.
- Fontes via `next/font/google`: Chakra Petch (`--font-chakra`, títulos e números) e IBM Plex Sans (`--font-plex`, texto). `body` usa números tabulares por padrão.
- Cabeçalho global fixo `components/AppHeader.tsx` (em `app/layout.tsx`): Visão Geral `/`, Telemetry Lab `/telemetry`, Debriefs `/debriefs` (placeholder até a etapa 5), Setup Lab `/setup`; frescura das fontes e identidade do piloto vêm de `/api/sync/status` (agora devolve também `driver` com uma leitura de uma linha de `drivers`), com uma única requisição por página compartilhada com `DataFreshness` (`lib/use-sync-status.ts`).
- "Atualizar dados" saiu do cabeçalho antigo da Visão Geral para o cabeçalho global. A sequência (sync/all → sync/telemetry → sync/rating-history) foi extraída sem mudanças para `lib/data-sync-action.ts` e anuncia progresso/fim por eventos de janela; a Visão Geral escuta e recarrega o dashboard.
- `AppTabs` ficou só com o botão "Favoritos" (bookmarklets); a navegação entre áreas é do cabeçalho.
- Componentes base em `components/ui/`: `Panel`/`PageTitle`, `SegmentedControl`, `SelectPill` (select nativo), `Chip` (tag/solid/pill/code), `KpiCard` (barrinha vertical de categoria dentro do cartão, minigráficos lines/steps/bars com a geometria do mockup em `lib/sparkline.ts`) e `CategoryHeading`.
- Ambiente local: `.env.local` tem `NEXT_PUBLIC_SUPABASE_URL` e a chave de serviço como placeholders, então `npm run build` só coleta os dados das rotas com `NEXT_PUBLIC_SUPABASE_URL` vindo de `SUPABASE_URL` no ambiente do processo, e o dev server local não lê o Supabase (as rotas respondem erro de chave). Não é regressão desta etapa.

## Redesign Night Grid — etapa 3: Telemetry Lab · semana ativa (26/09/2026)

- Tela em `components/ActiveWeekTelemetry.tsx` (orquestra dados) + `components/telemetry/` (`LapMap`, `RepresentativeLapChart`, `CornerByCorner`, `SectionPopup`); CSS só em `app/night-grid-telemetry.css` (`--ngt-`, classes `.ngt-`). `app/telemetry/page.tsx` usa `ng-page`; título e seletor Semana ativa / Race Debrief / Comparação de carros em `TelemetryTabs` (as duas últimas ainda com a UI antiga até a etapa 4). A frescura e o "Atualizar dados" ficam só no cabeçalho global.
- Parsing de CSV/IBT e interpolação saíram sem mudança para `lib/telemetry-trace.ts` (+ `hasCompleteGps`: GPS em 90% das amostras, do início ao fim, sem buraco > 3% da volta; o subtítulo só diz "traçado completo no GPS" quando isso vale).
- Análise em `lib/lap-analysis.ts`: mesma base de tempo de antes (grade de 0,25%, 1/velocidade normalizada pelo tempo da volta), agora com TODOS os trechos de curva, tempo perdido de cada curva dentro da sequência (as partes somam o total) e métricas em unidades de pilotagem (ponto de freio em metros, velocidade mínima, volta ao acelerador em segundos, saída, % de pedal, volante, marcha, traçado). O lado esquerda/direita do traçado usa o produto vetorial correto (o sinal antigo estava invertido) e só aparece quando 80% das amostras concordam e a distância passa de 1,5 m.
- Sequências em `lib/corner-sequences.ts`: curvas separadas por menos de 120 m (1,5 × `ABSOLUTE_MERGE_GAP_METERS`, teto de 2,5% da volta) E sem que você e a referência voltem a acelerar tudo (≥ 95% por 50 m) entre os ápices. Só a proximidade encadeava demais: a detecção por heading devolve, por exemplo, Road Atlanta 1-8 como um complexo contínuo de 1,2 km. Cada trecho inclui a zona de frenagem (150 m antes) e 40 m de saída, sem sobrepor o vizinho.
- Textos em `lib/engineer-talk.ts` (voz de engenheiro: décimos/centésimos, metros, km/h, % de pedal; sem "p.p.", "Δ", "--"). A causa-raiz citada e o conselho seguem a ordem das fases da curva (freio → meio → acelerador → saída). Em sequência, o texto diz quem paga e quem ganha (sacrifício que compensa, que não compensa, ou entrada forte que custa a saída).
- Cartões de contexto: os 3 primeiros por (tem volta, teve corrida, sessões, voltas); os demais num seletor "N contextos com atividade". O gap dos cartões não abertos vem só de cache local (`localStorage`, chave `ngt-context-gap:v1`), sem baixar telemetria extra. `/api/telemetry/active-week` passou a devolver `car.category` (sports/formula) e `car.carClass` (GT3/GTP/LMP2 por `car_groups`, com reforço por nome para LMP2), consultas pequenas e não fatais.
- Saíram desta tela: gráfico de 10 canais, relatório de inputs/microcorreções (volta na etapa 4 com o Race Debrief/Comparação). A consistência por setor já não estava aqui (continua no Race Debrief).
- Observado na validação local: nenhuma volta representativa desta semana tinha `telemetry_path`, e o fallback ao vivo do Garage61 respondeu 401 no ambiente local; a interface foi testada com a telemetria armazenada de outra volta real da mesma pista (troca feita só no navegador).

## Redesign Night Grid — etapa 4: Race Debrief e Comparação de carros (26/09/2026)

- Race Debrief novo: `components/telemetry/RaceDebriefView.tsx` + `/api/telemetry/race-debrief` (Supabase-first, sem chamada ao Garage61; volta sem `telemetry_path` não é baixada ao vivo). Seletor das últimas 40 corridas (race_results) casadas com a sessão de corrida (session_type 3); só voltas `sessionType = 3` do evento. Cache em `race_debriefs` com `rating_category = "race:<irstats_race_id>"` (CACHE_VERSION, invalidado quando muda o conjunto de voltas com telemetria; no máximo 30 linhas; só grava em produção). As linhas antigas por categoria do Meu Debrief não são tocadas.
- "Curva a curva × Consistência": `lib/self-consistency.ts` (trechos/sequências de `lib/corner-sequences.ts`; variação de freio em m, acelerador em s, volante em °; terço mais rápido contra o mais lento; ganho de repetir; acerto) e textos em `lib/debrief-talk.ts`. Degrada com < 3 voltas com telemetria (só aviso) e < 5 (sem rápidas × lentas).
- Microcorreções: `lib/microcorrections.ts` (inversão do volante de pelo menos 4°, movimento de até 0,5 s, acima de 60 km/h, reamostrado a 20 Hz; por minuto no debrief, por volta na comparação). Não confundir com as "correções" relativas de `lib/traction-events.ts`, que continuam existindo.
- `lib/sector-report.ts` (extraído da rota sectors) agora filtra `sessionType = 3`: o evento Garage61 junta classificação e corrida.
- Comparação de carros: `components/telemetry/CarCompareView.tsx`; a rota `car-comparison` ganhou `avgLapSeconds`, `microcorrections`, `fastestLap` (id + distâncias das microcorreções), `ownCarId`, `plausibleLapCount` e `compact=1` (sem curvas/GPS por setor). Curva a curva = `compareLaps` da semana ativa contra o carro escolhido; popup da etapa 3 reaproveitado (`refNoun`/`refLabel`; `lib/engineer-talk.ts` aceita `carNoun()`).
- Limitação de dados observada: as corridas desde 27/08 não têm telemetria armazenada (`telemetry_path` nulo); o debrief mostra resultado, ritmo e setores e avisa que falta telemetria.

- Build intermitente: `next/font/google` (Big Shoulders) falhou 2 vezes na Vercel em 23-24/09 ("Failed to find font override values"); um redeploy resolve. Se repetir, trocar por `next/font/local`.

## Redesign Night Grid — etapa 1: base visual (25/09/2026, branch `redesign-ui-b`)

- Plano e decisões fixas: `docs/redesign-plan.md`; referência visual: `docs/redesign-mockup/*.dc.html`.
- Tokens em `app/night-grid.css` com prefixo `--ng-` (paleta do plano). Os tokens antigos de `app/globals.css` ficam intactos até as telas antigas serem migradas; depois os dois conjuntos podem ser unificados. O tema claro (`ThemeToggle`, `data-theme="light"`) tem uma tradução provisória dos tokens `--ng-`, não desenhada no mockup.
- Fontes via `next/font/google`: Chakra Petch (`--font-chakra`, títulos e números) e IBM Plex Sans (`--font-plex`, texto). `body` usa números tabulares por padrão.
- Cabeçalho global fixo `components/AppHeader.tsx` (em `app/layout.tsx`): Visão Geral `/`, Telemetry Lab `/telemetry`, Debriefs `/debriefs` (placeholder até a etapa 5), Setup Lab `/setup`; frescura das fontes e identidade do piloto vêm de `/api/sync/status` (agora devolve também `driver` com uma leitura de uma linha de `drivers`), com uma única requisição por página compartilhada com `DataFreshness` (`lib/use-sync-status.ts`).
- "Atualizar dados" saiu do cabeçalho antigo da Visão Geral para o cabeçalho global. A sequência (sync/all → sync/telemetry → sync/rating-history) foi extraída sem mudanças para `lib/data-sync-action.ts` e anuncia progresso/fim por eventos de janela; a Visão Geral escuta e recarrega o dashboard.
- `AppTabs` ficou só com o botão "Favoritos" (bookmarklets); a navegação entre áreas é do cabeçalho.
- Componentes base em `components/ui/`: `Panel`/`PageTitle`, `SegmentedControl`, `SelectPill` (select nativo), `Chip` (tag/solid/pill/code), `KpiCard` (barrinha vertical de categoria dentro do cartão, minigráficos lines/steps/bars com a geometria do mockup em `lib/sparkline.ts`) e `CategoryHeading`.
- Ambiente local: `.env.local` tem `NEXT_PUBLIC_SUPABASE_URL` e a chave de serviço como placeholders, então `npm run build` só coleta os dados das rotas com `NEXT_PUBLIC_SUPABASE_URL` vindo de `SUPABASE_URL` no ambiente do processo, e o dev server local não lê o Supabase (as rotas respondem erro de chave). Não é regressão desta etapa.

## Redesign Night Grid — etapa 6: Setup Lab (26/09/2026, branch `redesign-ui-b`)

- `/setup` usa `components/setup/` (`SetupLabView`, `EngineerChat`, `ProposalPanel`, `SetupComparator`) e `app/night-grid-setup.css`; `components/SetupLab.tsx` foi removido (só era usado por `/setup`). Referência: `docs/redesign-mockup/Setup.dc.html`.
- Topo: carro+pista da season e **setup ativo**. A conversa (`engineer_conversations`, uma por piloto/season/carro/pista, com carregar e "Nova conversa") é sempre sobre o setup ativo. Digitar `/` abre o menu de setups do carro (`/setup Nome`) e os citados aparecem como chip `@ Nome`; no máximo 2 citações entram no prompt, como diferença real contra o ativo. Os chips de sintoma só preenchem o campo.
- Turnos gravados ganharam campos opcionais: no piloto `setupId`, `setupName`, `onProposal`, `mentions[{id,name}]`; no engenheiro `proposal`. Regenerar reaproveita o setup e as citações gravados no turno do piloto.
- Proposta estruturada (`lib/engineer-proposal.ts`): o prompt numera os parâmetros do setup ativo (p1, p2...) e pede, só quando houver mudança concreta, um bloco final `<proposta>{json}</proposta>` com `id`, direção e passos. O servidor separa o bloco do texto, valida e resolve A → B antes de gravar; bloco ausente ou inválido vira "sem proposta ainda" e nunca quebra o chat. B só ganha número para inteiros sem unidade física (posições, cliques); valores contínuos (N/mm, %, graus) aparecem como "↑ 1 passo". Com "B · ... (proposta)" escolhido como setup ativo, a próxima proposta acumula sobre a anterior. Nenhum `.sto` é reescrito.
- "Comparar dois setups" segue em `/api/setup/compare` (diff determinístico) e agora devolve `explanation` de `lib/setup-explain.ts`: frase-resumo, "como você vai sentir" por fase, "quando usar cada um", passos de teste específicos e glossário só com os termos usados. Sem LLM e sem custo. Os nomes falados são encurtados (`shortPairNames`: "Quali" × "Race"). Leituras da sessão (pressão quente, pneu restante, folga da mola central) ficam fora da análise porque não são ajuste.
- Textos de `lib/setup-diff.ts` e o prompt (`lib/engineer-prompt.ts`) reescritos no tom de engenheiro de pista: sem "Setup A/B" genérico, sem "aba • seção", sem "--". Corrigidos: "Brake Pressure Bias" caía em pressão de pneu e Splitter não contava como aerodinâmica.
- O que o mockup não redesenha ficou no rodapé recolhível "Biblioteca local, anexar setup e importação": biblioteca local privada, envio de `.sto` para o cofre e os favoritos de importação. Copiar e Regenerar ficam sob cada resposta do engenheiro.

## Debriefs por classe, campo completo e Plano e volta (13/10/2026)

- **Segmentos.** Debriefs e Visão separam carteira e classe: Super Formula, GT3 e IMSA, sem visão "Sports Car" geral. A GT Sprint Series (Simucube) corre com carros GT3 e conta como GT3 (`/gt3|gt sprint/i` em `app/api/dashboard/report/route.ts`; antes 6 das 21 corridas Sports da S4 ficavam fora de GT3 e de IMSA).
- **Comparação sempre no mesmo ponto.** Season atual contra a anterior da semana 1 até a semana atual (blocos de 7 dias a partir do início oficial de cada season), nunca contra a anterior inteira; a week compara com as outras semanas da season (regra de 09/09) e, nos indicadores do campo, com a mesma semana da anterior. `section.field.referenceLabel` traz o rótulo.
- **Campo completo da corrida.** Novo bloco `section.field` (`lib/debrief-types.ts`, cálculo puro em `lib/debrief-field.ts` com testes, leituras do Supabase em `lib/debrief-field-data.ts`): permanência (corridas com ≥ 90% das voltas do líder da classe), saída antecipada (< 90%), resultado vs esperado (Δ iR real menos o Δ da fórmula comunitária de `lib/agent-ibt-result.ts` para a posição que o iRating previa; estimativa, erro médio de 1,6 iR em 31.956 linhas), ritmo vs grid (percentil da melhor volta na classe), pódios/vitórias (posição na classe), cascata de desfechos (concluídas, até 1 volta, < 25%, 25–50%, 50–75%, 75–90%), causas da saída e quadro por carro. Fonte: `race_field_results` (tabela do agente), só colunas leves e só as corridas do recorte (lotes de 40); nunca linhas do campo para o navegador.
- **Causas da saída** (`classifyExit`, regra automática, evidência média): volta 1 (≤ 1 volta), fora da pista na última volta, dano (alguma das 3 voltas antes da última > 15% mais lenta que a mediana) ou parada brusca com ritmo normal. Lê as voltas (`laps`, sessionType 3, mesmo carro e pista, ±3 h) só das poucas corridas que terminaram cedo; sem voltas a saída fica em "sem voltas para classificar". **O tipo de incidente (contato, fora da pista, perda de controle) não existe em nenhuma tabela**; só se infere pela assinatura das voltas.
- **UI.** Debriefs: oito indicadores (Saldo, Permanência, Resultado vs esperado, Ritmo vs grid, Perdas grandes, Pódios, Incidentes, Sequência), "Ritmo contra o grid × resultado", cascata, causas e quadro por carro (`components/debriefs/DebriefField.tsx`, CSS aditivo em `app/night-grid-debriefs.css`). Sem o bloco `field` (campo ainda não importado) a tela mostra os painéis anteriores. O cache local do navegador subiu para `iracing-debrief-v9-`. Visão Geral: painel "Sports Car por classe" (`components/overview/ClassSplit.tsx`) reaproveitando o mesmo `/api/dashboard/report`.
- **Guard-rails mantidos.** O relatório segue com cache em memória de 120 s por scope+segmento; nenhuma escrita em Storage, cron novo ou backfill. O custo extra por requisição fria é uma consulta paginada a `race_field_results` (~poucos milhares de linhas, 9 colunas) e até 40 consultas pequenas de voltas das saídas.
- **Plano e volta (Telemetry Lab).** Nova subaba ao lado de Semana ativa, Race Debrief e Comparação de carros (que seguem iguais); ver `app/api/telemetry/plan/route.ts`, `lib/telemetry-plan.ts` e `components/telemetry/TrainingPlan.tsx`.
- **Referência visual aprovada:** mockup no Artifact "Racing Analytics — adições ao app atual" (telas 0–8), construído sobre o CSS real.

### Painéis, agente e interface · 13/12/2026

O RacingAnalyticsAgent alimenta resultados, voltas, setups e referências via /api/agent/ingest. Os nomes antigos em campos e URLs permanecem por compatibilidade. A ingestão de telemetria invalida laps, a de setups invalida results (inclui o inventário na impressão digital). O orçamento e a lista de aquecimento continuam iguais.

O cache de leituras dos painéis está em lib/panel-cache.ts. Veja docs/CACHE.md para os prazos e exceções. O status compartilhado detecta mudanças das datas das fontes e atualiza os painéis montados. Atualizar dados reaproveita a resposta de status. O Race Debrief usa diretamente a corrida padrão resolvida pelo servidor. A comparação paraleliza metadados independentes e limpa a semana ao trocar pista ou temporada. A primeira leitura sem cache continua dependente do histórico e das verificações GPS.

O arquivo app/night-grid-glass.css aplica reflexos em CSS nos controles, navegação e popups. A referência https://liquidglass.onemorethink.dev/ descreve refração via WebGL2. A aplicação mantém as superfícies analíticas sólidas e usa desfoque apenas em superfícies sobrepostas e navegação, com alternativas para contraste e movimento reduzido. Verificações locais com dados simulados em 390 e 1440 px. Latência e consumo de produção ainda não medidos.
