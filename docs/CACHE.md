# Cache compartilhado (servidor/CDN)

## Histórico completo em 17/12/2026

A abertura com cache vazio faz até três chamadas de leitura. `analytics_history_meta` fornece piloto, temporadas e classes. `analytics_history_races` recebe o intervalo de 84 dias ou limites nulos para toda a carreira. `analytics_history_field` traz apenas a classe do piloto nas primeiras 200 corridas com ID numérico do segmento, incluindo não largantes. As linhas chegam em ordem de cust_id para preservar desempates. As tuplas JSON são escalares para o PostgREST e evitam o corte de 1.000 linhas. O servidor remonta os objetos em `lib/history-data.ts` e mantém as fórmulas de `raceFieldMetrics`. Nenhum participante individual vai para a resposta pública.

Em uma comparação local do GT3 completo com o banco real e caches vazios, a leitura passou de 11 para 3 chamadas e de 1.374.136 para 513.798 bytes de respostas descomprimidas. O JSON final foi idêntico. Os valores não representam tráfego faturado. As janelas, tags e regras de invalidação permanecem as mesmas.

## Operação a partir de 17/12/2026

- `reserve_telemetry_download` debita o tamanho registrado em Storage no dia UTC antes da leitura, sob concorrência. Teto de 100 MiB, quatro leituras simultâneas por instância. Range, ETag e tamanho validam a transferência. Reservas incertas permanecem debitadas até virar o dia. `downloads` conta autorizações, inclusive tentativas interrompidas. Não há reembolso automático nem tarefa de limpeza.
- `analytics_sync_snapshot` concentra as oito consultas do cabeçalho em uma chamada. A aba acompanha a última volta e as invalidações por fonte, independentemente da atividade do agente. As respostas respeitam Age, geração e fronteiras do calendário. Setup permanece privado e revalidado.
- Histórico usa janelas de 180 s no Data Cache, com metadados, corridas por piloto e início de temporada (84 dias, fim exclusivo) e saída por segmento. O seletor do debrief tem janela de 120 s. Apenas a corrida escolhida recebe detalhes das voltas. O cliente reaproveita o ID retornado na abertura padrão. A carreira usa `analytics_career_rollup` por piloto em janelas de 300 s. As tags permitem invalidar antes desses prazos.
- Aquecimento limitado a overview, active-week, inventory e library. Plan segue sob demanda. A gravação remove versões obsoletas listadas na migration após sete dias sem lease ativo e conserva a regra geral de 14 dias, 512 entradas e 64 MiB.
- Nos logs da Vercel, filtre `event=analytics`. `route` identifica o contrato, `ms` mede o servidor, `supabaseRequests` conta chamadas do cliente administrativo, `storageBytes` conta bytes de telemetria lidos e `calculations` marca recomputações. Compare períodos semelhantes. HIT da CDN não invoca o servidor. Esses números não incluem a renderização nem representam egress faturado. Não há armazenamento adicional no banco.

Temporada ativa (14/12/2026) — A comparação normaliza a abertura para a chave da temporada oficial. Lista e detalhes atuais ficam até 6 h no servidor enquanto limpos e até 300 s na CDN. Histórico continua sob demanda com 300 s. A lista expira na virada semanal e a Semana 13 prioriza testes recentes. Quando todas as voltas elegíveis pertencem à semana selecionada, uma comparação compacta de temporada válida pode alimentar o mesmo recorte sem novos downloads. Invalidações por laps e results permanecem globais. Telemetria ativa e plano usam 120 s e respeitam o limite oficial da semana, inclusive quando não há lease. A consulta de calendário usa a tag results por 300 s. Sem ampliação das cotas.

## Arquivos de telemetria — 14/12/2026

A leitura comum em lib/telemetry-storage.ts prioriza voltas da temporada vigente, incluindo a semana de testes. lib/telemetry-calendar.ts usa o ID da temporada ou a data da corrida quando só há o horário. O calendário é compartilhado com a comparação e a escolha é refeita na virada oficial. Referências são por carro e pista e usam uploaded_at como versão, inclusive no Race Debrief. A análise derivada inclui a versão no conjunto de voltas e a resposta do debrief usa a tag telemetry-ref. Na retenção das 30 análises, corridas atuais do seletor têm preferência.

O Data Cache do Next guarda amostras gzip de até 700 KiB com chave opaca por arquivo e temporada ou versão, sob demanda, por até 91 dias, sujeito a evicção. Uma volta nova invalida listas e cálculos, sem apagar as amostras imutáveis de outra volta. Histórico, arquivos maiores e leituras sem temporada identificável seguem disponíveis com memória local. Na memória de 60 entradas, o histórico pode ocupar lugares livres e, sob pressão, mantém uma janela rotativa de 12. Leituras simultâneas do mesmo arquivo na mesma instância compartilham uma promessa. Falhas, arquivos vazios e bloqueios não entram no cache compartilhado. O orçamento continua sendo verificado em cada download real. Sem aquecimento em massa ou publicação dos arquivos do Data Cache na CDN.

Abertura da comparação (14/12/2026) — initial=1 compõe a lista e a primeira pista compacta a partir das chaves compartilhadas existentes. lookupOnly evita calcular o detalhe ausente durante essa leitura. A resposta combinada usa o menor TTL restante das duas entradas e as tags laps e results. Dados vencidos não recebem cache de CDN. Não há pré-aquecimento de telemetria.

## Correção de frescor — 21/10/2026
- Incidente: resultados no banco, overview de 20/10 e relatórios de 17/10; reserva de 64 esgotada e orçamento normal de 128 ocioso. Aquecimento forçava comparações frescas e versões antigas antes das telas principais.
- `claim_analytics_cache_refresh`: reserva de 64 exclusiva para mudanças reais de results nas telas atuais (overview, active-week, debrief padrão, plan, setup e seis reports) e telemetry-ref. Seletores históricos e mudanças somente de laps usam o orçamento normal. Se a reserva acabar, pode usar vagas normais livres; teto total continua 192/dia, lease e reset diário preservados.
- `analytics-warm-plan.ts`: deduplica versões pela geração mais recente da URL antes de filtrar vencimento; aquece apenas rotas vencidas, no máximo oito. Prioriza visão geral e semana ativa entre as rotas permitidas.
- Navegador: status compartilhado e overview revalidam ao recuperar foco/visibilidade e a cada 120s enquanto visíveis. Leituras normais com cache, sem sync nem force-refresh recorrente; status tem deduplicação mínima de 60s, overview de 30s no foco. Não há polling em aba oculta.
- Progresso durante ingestão: uma cópia calculada durante invalidação pode substituir uma cópia anterior, com refresh_after vencido e retorno false/no-store (nunca anunciada como fresh). Geração anterior à já persistida não sobrescreve a mais recente. Lease liberado ao salvar; tetos de tamanho/linhas/retenção intactos.
- Restaurado EXECUTE de `record_telemetry_download(bigint,boolean)` exclusivamente para service_role: estava negado ao servidor, impedindo contabilizar consumo. Anon/authenticated continuam sem acesso. Não houve ampliação de cotas.

Implementação: `lib/cache.ts`. Camadas: (1) CDN da Vercel via `Cache-Control: public, s-maxage=N, stale-while-revalidate=M` + header `Vercel-Cache-Tag`; (2) Data Cache do Next (`cachedQuery` = `unstable_cache`); (3) Map em memória por instância (mantido onde havia lógica delicada). Respostas com status != 200 saem `no-store`. Nada com cookie/auth por usuário ou conteúdo privado de setup vai para o CDN.

## Respostas persistentes e primeiro acesso (16/10/2026)

`lib/durable-cache.ts` envolve overview, report, active-week, plan, car-comparison, race-debrief, race-field, reference e os GETs privados inventory/library. A cópia de resultado em `analytics_response_cache` sobrevive a deploy/evicção da CDN. HIT lê apenas o JSON pronto; STALE entrega a última resposta válida e agenda recálculo com lease de 300s. Erros não substituem dados válidos. Mudanças de contrato exigem nova `version`. Não envolve chat, POSTs ou endpoints protegidos do agente.

- Teto de 512 variantes, 1,5 MiB por JSON e 64 MiB somados; retenção de derivados de 14 dias. Sem nova escrita em Storage ou alteração das cotas de telemetria.
- Até 128 atualizações por expiração/dia e reserva de 64/dia para dados invalidados por escrita; lease impede recálculos concorrentes entre instâncias. Dados invalidados toleram até 15 minutos de atualização; orçamento indisponível após esse prazo retorna indisponibilidade, nunca dado antigo indefinidamente. Horizonte máximo de derivados: sete dias.
- Invalidação por tag é registrada independentemente de a variante já existir. Cálculo iniciado antes da gravação não pode persistir/publicar resultado antigo como novo. RPCs são SECURITY INVOKER, search_path vazio e exclusivas de service_role; tabelas com RLS e sem acesso anon/authenticated.
- Semana/calendário: `cacheValidUntil` deriva do início oficial das seasons; active-week usa seu week.end. A cópia persistente/CDN não atravessa essa fronteira.
- Depois de escritas, preparação em background de até oito variantes, duas simultâneas e uma execução por cinco minutos, usando o orçamento global. Apenas metadados de lib/analytics-warm-routes.json são elegíveis. A função protegida `/api/analytics/prepare` tem vida própria de 300s (ingest tem só 30s), deadline de 220s e cada fetch até 50s. Sem cron adicional. Destino fixo PRD; segredo apenas em header. Arquivos privados de setup e conversa nunca vão ao CDN; inventory/library respondem private,no-cache.
- Preparação explícita de publicação: `node scripts/warm-analytics.mjs`; usa a mesma lista de cinco rotas, inclusive ao verificar manifestos antigos. Limites de 32 MiB recebidos e 20 minutos, concorrência dois. Manifest somente de URLs/tempos em .vercel (ignorado). `--verify` mede novamente as URLs; falha se houver erro, pendência ou resposta acima de 3s. `--refresh` exige segredo e respeita leases/orçamento.
- `.github/workflows/prepare-analytics.yml` executa preparação e medição em cada deployment Production concluído; origem fixa, sem secrets, pacotes extras ou cron. Job limitado a 12 minutos, sem execuções concorrentes. Resultados persistidos anteriores continuam disponíveis durante publicação/preparação.

A meta de 3s precisa ser medida no navegador e nas variantes preparadas. Uma variante realmente inédita sem resultado persistido ainda exige seu primeiro cálculo; não interpretar CDN HIT como prova de cold start nem prometer latência absoluta da rede. Preparação depois de publicação e invalidação contínua são parte do fluxo.

## Invalidação por conteúdo (19/10/2026)

`invalidate()` só marca o cache como desatualizado quando os dados-fonte mudaram de fato. A RPC `invalidate_analytics_cache_if_changed` compara uma impressão digital por tag (`analytics_source_fingerprint()`: contagens/somas de race_results, rating_history, laps, lap_sectors, setup_files etc.) com a última que invalidou (`analytics_cache_control.fingerprints`). Sync sem novidade = nenhuma entrada suja, nenhum refresh, nenhum warm. `sync-status` não tem impressão digital e sempre invalida (sem entradas duráveis). Se a RPC faltar, cai para a invalidação incondicional antiga. Quando o orçamento de refresh acaba, usuários recebem o último payload válido como `STALE` em vez de erro (só requisições automáticas de warm recebem 503). Ao criar nova tabela que alimente uma rota em cache, inclua-a na função de impressão digital.

## Tags

| Tag | Cobre | Rotas GET |
|---|---|---|
| `results` | race_results, overview, report, debrief, inventory | dashboard/overview (s-maxage <=300, limitado à fronteira semanal, sem SWR), dashboard/report (300 + swr 3600), telemetry/race-debrief (300 + swr 3600), setup/inventory e setup/library (só Data Cache) |
| `laps` | active-week, plan, car-comparison, baselines, race-field | telemetry/active-week (120), telemetry/plan (120 + swr 300), telemetry/car-comparison (300 + swr 3600, respostas parciais por limite diário ficam fora do cache), telemetry/race-field (300/600 + swr 3600; vazio 60), telemetry/local-coach/baselines (só Data Cache 120s; protegida por `x-import-key`, nunca CDN público) |
| `telemetry-ref` | referências de telemetria | telemetry/reference GET (3600 + swr 86400; vazio/indisponível 60 + swr 300; erro no-store) |
| `sync-status` | frescor das fontes | sync/status (30 + swr 60) |

Rotas `setup/*` guardam apenas no Data Cache e respondem `private`. `?refresh=1` do overview ignora o cache e invalida a tag `results`.

## Invalidação (rotas de escrita, após resposta 2xx; `withInvalidate`)

- `results` + `laps` + `sync-status`: sync/all, sync/catalog, sync/car-groups, sync/irstats, sync/irstats/ingest, setup/garage61-import
- `results` + `sync-status`: sync/profile, sync/rating-history
- `laps` + `sync-status`: sync/incremental, sync/laps, sync/laps-all, sync/laps-batch, sync/garage61-laps, sync/telemetry, sync/telemetry-backfill
- `results` + `laps` + `telemetry-ref` + `sync-status`: cron/hourly-sync
- `results` + `laps`: season-calendar/import, setup/inventory POST
- `telemetry-ref` + `laps`: telemetry/reference POST

Invalidação = `revalidateTag` + `invalidateByTag` (`@vercel/functions`); falhas são só logadas e nunca quebram a rota de escrita. Guard-rails de cota (TTL, Maps, limites) permanecem.

## Leituras de volta/referência e cliente

- `GET /api/garage61/laps/{id}/telemetry`: dado imutável por id. 200 com payload: `public, s-maxage=31536000, max-age=31536000, immutable` + `Vercel-Cache-Tag: laps`. Erros e CSV vazio: `no-store`. Storage primeiro, Garage61 como fallback (inalterado).
- `GET /api/telemetry/reference`: `cachedJson` tag `telemetry-ref`; referência real 3600 + swr 86400; sem referência/indisponível 60 + swr 300; erro `no-store`. O POST invalida `telemetry-ref` + `laps` via `withInvalidate`.
- `setup/inventory` e `setup/library`: `private, no-cache` após o wrapper durável (nunca `public`); POST ao mesmo URL invalida a cópia do navegador. `setup/engineer/chat` GET continua sem header de cache (thread muda a cada POST).
- Clientes: leituras (CarCompareView, ActiveWeekTelemetry, SetupLabView chat) não usam mais `cache: "no-store"`; `no-store` só em POST/DELETE, `?refresh=1` do overview e retry do debrief. CarCompareView não rebusca a lista quando `season` muda de `auto` para o id resolvido.

### Painéis no navegador e agente · 13/12/2026

- Após uma gravação do agente, telemetry invalida laps, ibt_setup invalida results, result e ibt_result invalidam results e laps, reference invalida telemetry-ref e laps. Todos invalidam sync-status. Duplicatas retornam antes da gravação.
- lib/panel-cache.ts compartilha GETs JSON por URL completa na aba do navegador. Limite de 36 respostas de até 2 milhões de caracteres cada. Até 120 s, ou 300 s para comparação, respeitando a geração, o TTL e a fronteira semanal quando informados. O cache ignora erros, parciais, STALE e no-store. Promessas de uma geração anterior não repovoam a atual.
- O status já consultado pelo cabeçalho acompanha as datas de resultados, telemetria, setups e referências. Mudanças detectadas, atualizações manuais e uploads locais invalidam os painéis. A detecção pelas datas pode não captar uma importação histórica que não avance a data mais recente. Não há notificações em tempo real.
- Inventário e biblioteca privados podem iniciar da última visualização em memória e revalidam sempre. Chat, mutações e CSVs ficam fora do cache JSON. A Visão Geral limita também a validade da prévia local. Atualizar dados na Visão Geral mantém o bypass explícito.
