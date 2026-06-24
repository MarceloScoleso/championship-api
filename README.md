# championship-api

API Node/TypeScript + Prisma 5 + PostgreSQL (Render) para gerenciar campeonatos entre amigos.

Todas as respostas seguem o envelope:

```json
{ "sucesso": true,  "dados": ... , "total": N, "mensagem": "..." }
{ "sucesso": false, "erro": "...", "detalhes": [ ... ] }
```

Todas as rotas sob `/api/*` (exceto `/api/auth/*`) exigem `Authorization: Bearer <token>`.

---

## Endpoints novos / alterados

### `GET /api/dashboard`

Endpoint agregado para a Home — substitui as ~2N+1 chamadas antigas por 1 única ida ao banco.

Query params (opcionais):
- `limitRecent`   (default **5**, 0..50) — últimas partidas CONCLUIDAS
- `limitUpcoming` (default **5**, 0..50) — próximas partidas PENDENTES
- `topN`          (default **5**, 1..30) — linhas da mini-tabela por campeonato EM_ANDAMENTO
- `temporada`     — filtra campeonatos pela temporada

Response `dados`:
```json
{
  "campeonatos": [ /* todos os do usuário (c/ times, campeao, totais, partidasConcluidas, ultimaPartidaEm) */ ],
  "times":       [ /* todos os times */ ],
  "resumo": {
    "emAndamento": 2, "finalizados": 5, "rascunhos": 1,
    "totalTimes": 12, "totalPartidas": 40, "totalConcluidas": 28
  },
  "ultimasPartidas":  [ /* concluídas, desc por dataRealizacao */ ],
  "proximasPartidas": [ /* pendentes, asc por dataPrevista, nulls last */ ],
  "classificacoes": [
    { "campeonatoId": "uuid", "campeonatoNome": "...", "tabela": [ /* topN linhas */ ] }
  ]
}
```

Header: `Cache-Control: private, max-age=15`.

**Campos derivados por campeonato** (em cada item de `dados.campeonatos`):
- `partidasConcluidas: number` — `COUNT(partida)` com `status = CONCLUIDA` daquele campeonato.
- `ultimaPartidaEm: string | null` — `MAX(dataRealizacao)` entre as partidas CONCLUIDAS (ISO-8601; `null` se nenhuma). Usado pela tela de Histórico no front para evitar N+1.

---

### `GET /api/ranking-global`

Ranking acumulado de **todos** os times dos campeonatos do usuário. Times sem partidas aparecem zerados no fim.

Query params (opcionais): `desde=YYYY-MM-DD`, `ate=YYYY-MM-DD`, `tipo=PONTOS_CORRIDOS|MATA_MATA|MISTO`, `campeonatoIds=id1,id2`, `temporada=2025`.

Ordenação: `pontos DESC, saldoGols DESC, golsPro DESC, timeNome ASC`.

Exemplo:
```json
{
  "sucesso": true, "total": 4,
  "dados": [
    { "posicao": 1, "timeId": "...", "timeNome": "Palmeiras",
      "jogos": 12, "vitorias": 8, "empates": 2, "derrotas": 2,
      "golsPro": 25, "golsContra": 10, "saldoGols": 15,
      "pontos": 26, "campeonatos": 2, "aproveitamento": 0.7222 }
  ]
}
```

---

### `GET /api/highlights`

Destaques automáticos escopados ao usuário.

Query params (opcionais): `campeonatoId`, `desde`, `ate`, `temporada`.

Cada item:
```json
{
  "type":  "WIN_STREAK" | "UNBEATEN" | "BEST_ATTACK" | "BEST_DEFENSE"
         | "LOSS_STREAK" | "BIGGEST_WIN" | "TOP_SCORER_TEAM",
  "title": "Melhor sequência de vitórias",
  "team":  { "id": "...", "nome": "Flamengo", "foto": null },
  "value": "5 vitórias seguidas",
  "tone":  "primary" | "danger" | "warning" | "info",
  "meta":  { /* campos brutos */ }
}
```

Regras:
- **WIN_STREAK** — maior sequência histórica de vitórias (≥ 2).
- **UNBEATEN**   — ≥ 3 jogos e 0 derrotas (desempate: mais jogos).
- **BEST_ATTACK** — mais golsPro (desempate: menos jogos).
- **BEST_DEFENSE** — ≥ 3 jogos e menos golsContra.
- **LOSS_STREAK** — sequência **atual** de derrotas (≥ 2).
- **BIGGEST_WIN** — maior diferença de gols numa única partida.
- **TOP_SCORER_TEAM** — time com mais gols em uma única partida.

Partidas sem `dataRealizacao` são ordenadas pelo fallback `(rodada, id)` para determinismo.

---

### `GET /api/campeonatos/:id/partidas`  *(estendido)*

Novos query params:
- `limit`   (default **50**, max **200**)
- `offset`  (default 0)
- `since`   / `until` — ISO8601; filtra por `dataRealizacao`
- `sort`    — `dataRealizacao` | `rodada` | `criadoEm` (default `criadoEm`)
- `order`   — `asc` | `desc` (default `asc`)

Filtros já existentes mantidos: `status`, `fase`, `grupoId`, `rodada`.

Envelope: `{ sucesso, total, limit, offset, dados: [...] }`.

### `GET /api/partidas`  *(novo, cross-campeonato)*

Mesmos filtros acima + `campeonatoIds=id1,id2` e `temporada`. Respeita isolamento — só retorna partidas de campeonatos do usuário.

---

### `GET /api/times/:id/stats`

Estatísticas cumulativas de um time consideradas **apenas** as partidas dos campeonatos do usuário autenticado.

Query params opcionais: `desde`, `ate`, `tipo`, `temporada`.

Response `dados`:
```json
{
  "time": { /* Time */ },
  "jogos": 10, "vitorias": 6, "empates": 2, "derrotas": 2,
  "golsPro": 18, "golsContra": 9, "saldoGols": 9,
  "pontos": 20, "aproveitamento": 0.6667,
  "titulos": 1, "campeonatosDisputados": 3,
  "maiorSequenciaVitorias": 4,
  "maiorGoleadaAFavor":  { "partidaId": "...", "golsPro": 5, "golsContra": 0, "adversario": { /* Time */ } },
  "maiorGoleadaSofrida": { "partidaId": "...", "golsPro": 0, "golsContra": 4, "adversario": { /* Time */ } },
  "ultimasPartidas": [ /* últimas 10 concluídas (desc) */ ]
}
```

---

### `GET /api/times/:id/historico`  *(novo)*

Histórico/carreira do time agregado entre **todos** os campeonatos do usuário, com recordes,
breakdown por campeonato e uma descrição "engraçada" gerada por IA (cacheada).

Isolamento tenant: 404 se o time não existir ou for de outro usuário.

Response `dados`:
```json
{
  "time": { "id": "...", "nome": "Palmeiras", "foto": null },
  "stats": {
    "jogos": 20, "vitorias": 12, "empates": 4, "derrotas": 4,
    "golsPro": 38, "golsContra": 19, "saldoGols": 19, "pontos": 40,
    "aproveitamento": 0.6667, "campeonatos": 3, "titulos": 1, "vices": 1
  },
  "campeonatos": [
    { "id": "...", "nome": "Brasileirão", "tipo": "PONTOS_CORRIDOS", "status": "FINALIZADO",
      "posicao": 1, "totalTimes": 8, "campeao": true,
      "jogos": 14, "vitorias": 9, "empates": 3, "derrotas": 2, "golsPro": 28, "golsContra": 12 }
  ],
  "recordes": {
    "maiorGoleada": { "golsPro": 5, "golsContra": 0, "adversarioNome": "...", "adversarioFoto": null, "campeonatoNome": "..." },
    "piorDerrota":  { "golsPro": 0, "golsContra": 4, "adversarioNome": "...", "adversarioFoto": null, "campeonatoNome": "..." },
    "maiorSeqVitorias": 5, "maiorSeqInvicto": 9, "jogosSemSofrer": 7
  },
  "descricao": { "texto": "...", "fonte": "ia", "atualizadoEm": "2026-06-24T12:00:00.000Z" }
}
```

- `campeonatos[]` ordenado do mais recente ao mais antigo (`criadoEm desc`). `posicao` é a
  **colocação final** do time nos três formatos (helper `colocacoesFinais`):
  - **PONTOS_CORRIDOS** — posição na tabela.
  - **MATA_MATA** — pela fase de eliminação: campeão `1`, vice `2`, `3`/`4` quando há disputa de
    3º lugar (senão semifinalistas dividem o `3`), e faixas `5`/`9` para quem caiu nas
    quartas/oitavas (empate técnico de fase).
  - **MISTO** — mata-mata primeiro (mesma regra acima); os eliminados na fase de grupos vêm
    depois, em posições sequenciais a partir de `nº de classificados ao mata-mata + 1`.
  - `vices` (em `stats`) conta campeonatos FINALIZADO com `posicao === 2` — agora captura o
    vice-campeão de mata-mata e misto também (perdedor da final).
- `recordes.maiorSeqInvicto` = maior sequência sem derrota; `jogosSemSofrer` = total de clean sheets.
- **`descricao`** é gerada pela **Groq** (`llama-3.3-70b-versatile`, free tier) e **cacheada no
  banco** (colunas `descricaoIA*` em `Time`). Um hash dos números de carreira decide quando
  regenerar: enquanto o hash bate, servimos o texto cacheado sem chamar a IA. Requer `GROQ_API_KEY`
  no ambiente (Render/`.env`) — **sem a chave, ou em qualquer falha/timeout, `descricao.texto = null`**
  e o endpoint continua funcionando (o app usa um template local). Em caso de falha, o hash +
  timestamp são gravados (texto null) e há um **cooldown de 6h** antes de retentar o mesmo estado,
  evitando tempestade de retries.

---

### `GET /api/times/:id/confrontos`  *(novo)*

Retrospecto do time contra **cada adversário** (head-to-head), considerando apenas partidas
`CONCLUIDA` dos campeonatos do usuário. Isolamento tenant: 404 se o time não for do usuário.

Ordenado por nº de jogos desc (clássicos no topo). Resultado por `vencedorId` quando existir
(mata-mata/pênaltis), senão pelo placar. Envelope `{ sucesso, total, dados }`.

Cada item (`ConfrontoResumo`, perspectiva do `:id`):
```json
{
  "adversario": { "id": "...", "nome": "Galo", "foto": null },
  "jogos": 6, "vitorias": 4, "empates": 1, "derrotas": 1,
  "golsPro": 14, "golsContra": 7
}
```

### `GET /api/times/:id/confronto/:adversarioId`  *(novo)*

Detalhe do confronto direto entre os dois times (só jogos onde os dois lados são exatamente
`:id` e `:adversarioId`). 404 se qualquer um dos dois não for do usuário.

Response `dados` (`ConfrontoDetalhe`):
```json
{
  "timeA": { "id": "<:id>", "nome": "...", "foto": null },
  "timeB": { "id": "<:adversarioId>", "nome": "...", "foto": null },
  "jogos": 6, "vitoriasA": 4, "vitoriasB": 1, "empates": 1,
  "golsA": 14, "golsB": 7,
  "maiorGoleadaA": { "golsPro": 5, "golsContra": 0, "campeonatoNome": "..." },
  "maiorGoleadaB": null,
  "partidas": [
    { "partidaId": "...", "campeonatoNome": "...", "data": "2026-06-01T20:00:00.000Z",
      "timeCasaId": "...", "timeForaId": "...", "golsCasa": 3, "golsFora": 1,
      "faseMataMata": null, "rodada": 5, "vencedorId": null,
      "tipoDesempate": null, "penaltisCasa": null, "penaltisFora": null }
  ],
  "descricao": { "texto": "...", "fonte": "ia", "atualizadoEm": "2026-06-24T12:00:00.000Z" }
}
```

- `partidas[]` ordenado do mais recente ao mais antigo (sem data ao fim).
- `maiorGoleadaA`/`maiorGoleadaB` = maior diferença de gols a favor de cada lado (`null` se não houver).
- **`descricao`** é gerada pela **Groq** e **cacheada POR PAR** (tabela `confronto_descricoes`,
  chave = par ordenado por id). O texto é simétrico (cita os dois nomes) — mesma descrição nas duas
  perspectivas. Mesmo motor/regra da descrição de time: `GROQ_API_KEY`, hash do retrospecto
  invalidando o cache, cooldown de 6h em falha, e **fallback `texto: null`** (app usa template) sem
  a chave ou em erro.

---

### `PATCH /api/campeonatos/:id`  *(novo)*

Body: `{ "nome"?: string, "temporada"?: string | null }`. Exige role `OWNER` ou `ADMIN`.

### `GET /api/temporadas`

Lista distinct de temporadas do usuário com contagem de campeonatos por temporada, ordenado desc.

```json
{ "sucesso": true, "total": 2, "dados": [
  { "temporada": "2025", "totalCampeonatos": 4 },
  { "temporada": "2024", "totalCampeonatos": 2 }
]}
```

---

### `GET /api/events`  *(Server-Sent Events)*

Stream SSE autenticado. Aceita token via header `Authorization: Bearer <t>` **ou** query `?token=<t>` (browsers com `EventSource` nativo não enviam headers customizados).

Heartbeat `: ping\n\n` a cada 30 s.

Eventos emitidos:
- `partida.resultado.registrado` `{ partidaId, campeonatoId, timestamp }`
- `partida.resultado.removido`   `{ partidaId, campeonatoId, timestamp }`
- `campeonato.atualizado`        `{ campeonatoId, timestamp }`
- `time.criado`                  `{ timeId, timestamp }`
- `time.removido`                `{ timeId, timestamp }`

Um usuário só recebe eventos dos campeonatos/times dos quais faz parte.

> **Escala**: implementação in-process (EventEmitter). Se a API rodar em múltiplas instâncias, trocar `eventBus` por Redis pub/sub — consumidores não mudam.

---

## Migrations

1. **`20260420120000_temporada_e_backfill_datas`**
   - Adiciona `Campeonato.temporada: String?`.
   - Backfill: `temporada = EXTRACT(YEAR FROM criadoEm)::text` (ex.: `"2025"`).
   - Backfill: `Partida.dataRealizacao = atualizadoEm` para partidas `CONCLUIDA` sem `dataRealizacao` (legado).
   - Cria índices em `(campeonatoId, status, dataRealizacao)`, `(status, dataRealizacao)`, `(status, dataPrevista)`, `(userId, temporada)`.

Rode com:
```bash
npx prisma migrate deploy    # produção
npx prisma migrate dev       # desenvolvimento
```

## Consistência de datas
- `POST /partidas/:id/resultado` — se o payload não trouxer `dataRealizacao`, o servidor preenche com `now()`.
- `DELETE /partidas/:id/resultado` — zera `dataRealizacao`.
- `POST /campeonatos/:id/gerar-partidas` — **não** preenche `dataPrevista` (sem heurística de agendamento no momento); fica `null`.

## Limitações conhecidas / TODOs

- **Testes**: o projeto ainda não possui suíte de testes de integração. Os endpoints novos foram desenhados com filtros determinísticos para serem facilmente testáveis; `TODO: adicionar tests/integration/*.test.ts cobrindo happy path + isolamento por usuário quando o framework de testes for introduzido.`
- **SSE em serverless**: se migrar para um runtime sem streams persistentes (ex.: Lambda puro), SSE deixa de funcionar — nesse caso, implementar `GET /events/since?cursor=...` (long polling) com a mesma interface do `eventBus`.
- **Campeonatos compartilhados no listagem**: `GET /api/campeonatos` continua filtrando só pelo `userId` do criador. A granularidade via `CampeonatoUser` está disponível para permissão (roles), mas não é refletida no feed — preservado para não quebrar o comportamento atual.
- **Prisma generate**: `prisma generate` falhou localmente durante o desenvolvimento por lock de arquivo no Windows/OneDrive; por isso algumas operações que usam a nova coluna `temporada` têm cast `as any`. Depois de rodar `prisma generate` (ou `prisma migrate dev`), o cliente gerado traz os tipos — os casts podem ser removidos numa faxina futura.
- **Uploads**: Nenhum endpoint novo lida com upload; o fluxo de `/uploads` permanece inalterado.
