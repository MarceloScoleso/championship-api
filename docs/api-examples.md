# Exemplos de payload — endpoints agregadores

Payloads reais dos 4 novos endpoints agregadores, gerados a partir do shape exato
que os controllers retornam. Todos os UUIDs, datas e nomes abaixo são fictícios mas
respeitam os tipos de banco (UUID v4, `DateTime` em ISO-8601, `status` como enum).

Cabeçalhos de todas as requisições:

```
Authorization: Bearer <jwt>
Accept: application/json
```

---

## 1) `GET /api/dashboard?limitRecent=5&limitUpcoming=5&topN=5`

```json
{
  "sucesso": true,
  "dados": {
    "campeonatos": [
      {
        "id": "7c6f8f1a-0b3e-4c1a-9d12-0ab4e1a93f01",
        "nome": "Copa de Verão 2025",
        "tipo": "PONTOS_CORRIDOS",
        "criadoEm": "2025-12-28T14:02:11.421Z",
        "atualizadoEm": "2026-04-18T19:44:02.110Z",
        "campeaoId": null,
        "userId": "d2aa1b90-7f2b-48c9-9c0f-4cbd1c21a001",
        "classificadosPorGrupo": 2,
        "formatoMataMata": "JOGO_UNICO",
        "status": "EM_ANDAMENTO",
        "sorteioSeed": "a3e6-...-seed",
        "criteriosDesempate": ["PONTOS", "VITORIAS", "SALDO_GOLS", "GOLS_PRO", "CONFRONTO_DIRETO"],
        "temporada": "2025",
        "campeao": null,
        "_count": { "partidas": 20 },
        "times": [
          { "id": "11111111-1111-1111-1111-111111111111", "nome": "Flamengo",  "foto": null },
          { "id": "22222222-2222-2222-2222-222222222222", "nome": "Palmeiras", "foto": null },
          { "id": "33333333-3333-3333-3333-333333333333", "nome": "Corinthians","foto": null },
          { "id": "44444444-4444-4444-4444-444444444444", "nome": "São Paulo", "foto": null }
        ],
        "totalTimes": 4,
        "totalPartidas": 20,
        "partidasConcluidas": 12,
        "ultimaPartidaEm": "2026-04-18T19:30:00.000Z"
      },
      {
        "id": "99a2c311-2e10-4c7f-8b2f-0ab4e1a93f02",
        "nome": "Torneio de Aniversário",
        "tipo": "MATA_MATA",
        "criadoEm": "2024-11-10T10:00:00.000Z",
        "atualizadoEm": "2024-12-14T23:12:01.000Z",
        "campeaoId": "22222222-2222-2222-2222-222222222222",
        "userId": "d2aa1b90-7f2b-48c9-9c0f-4cbd1c21a001",
        "classificadosPorGrupo": 2,
        "formatoMataMata": "IDA_E_VOLTA",
        "status": "FINALIZADO",
        "sorteioSeed": "b9e1-...-seed",
        "criteriosDesempate": ["PONTOS", "VITORIAS", "SALDO_GOLS", "GOLS_PRO", "CONFRONTO_DIRETO"],
        "temporada": "2024",
        "campeao": { "id": "22222222-2222-2222-2222-222222222222", "nome": "Palmeiras", "foto": null },
        "_count": { "partidas": 7 },
        "times": [
          { "id": "11111111-1111-1111-1111-111111111111", "nome": "Flamengo",  "foto": null },
          { "id": "22222222-2222-2222-2222-222222222222", "nome": "Palmeiras", "foto": null }
        ],
        "totalTimes": 2,
        "totalPartidas": 7,
        "partidasConcluidas": 7,
        "ultimaPartidaEm": "2024-12-14T23:00:00.000Z"
      }
    ],
    "times": [
      { "id": "11111111-1111-1111-1111-111111111111", "nome": "Flamengo",   "foto": null, "criadoEm": "2024-08-01T00:00:00.000Z", "atualizadoEm": "2024-08-01T00:00:00.000Z" },
      { "id": "22222222-2222-2222-2222-222222222222", "nome": "Palmeiras",  "foto": null, "criadoEm": "2024-08-01T00:00:00.000Z", "atualizadoEm": "2024-08-01T00:00:00.000Z" },
      { "id": "33333333-3333-3333-3333-333333333333", "nome": "Corinthians","foto": null, "criadoEm": "2024-08-01T00:00:00.000Z", "atualizadoEm": "2024-08-01T00:00:00.000Z" },
      { "id": "44444444-4444-4444-4444-444444444444", "nome": "São Paulo",  "foto": null, "criadoEm": "2024-08-01T00:00:00.000Z", "atualizadoEm": "2024-08-01T00:00:00.000Z" }
    ],
    "resumo": {
      "emAndamento": 1,
      "finalizados": 1,
      "rascunhos": 0,
      "totalTimes": 4,
      "totalPartidas": 27,
      "totalConcluidas": 18
    },
    "ultimasPartidas": [
      {
        "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01",
        "campeonatoId": "7c6f8f1a-0b3e-4c1a-9d12-0ab4e1a93f01",
        "status": "CONCLUIDA",
        "timeCasaId": "11111111-1111-1111-1111-111111111111",
        "timeForaId": "22222222-2222-2222-2222-222222222222",
        "golsCasa": 3, "golsFora": 1,
        "rodada": 6, "faseMataMata": null, "jogo": null, "idaId": null, "grupoId": null,
        "estatisticaCasaId": null, "estatisticaForaId": null,
        "dataPrevista": null,
        "dataRealizacao": "2026-04-18T19:30:00.000Z",
        "criadoEm": "2026-01-02T12:00:00.000Z",
        "atualizadoEm": "2026-04-18T19:45:10.000Z",
        "timeCasa": { "id": "11111111-1111-1111-1111-111111111111", "nome": "Flamengo",  "foto": null },
        "timeFora": { "id": "22222222-2222-2222-2222-222222222222", "nome": "Palmeiras", "foto": null }
      }
    ],
    "proximasPartidas": [
      {
        "id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01",
        "campeonatoId": "7c6f8f1a-0b3e-4c1a-9d12-0ab4e1a93f01",
        "status": "PENDENTE",
        "timeCasaId": "33333333-3333-3333-3333-333333333333",
        "timeForaId": "44444444-4444-4444-4444-444444444444",
        "golsCasa": null, "golsFora": null,
        "rodada": 7, "faseMataMata": null, "jogo": null, "idaId": null, "grupoId": null,
        "estatisticaCasaId": null, "estatisticaForaId": null,
        "dataPrevista": "2026-04-25T21:00:00.000Z",
        "dataRealizacao": null,
        "criadoEm": "2026-01-02T12:00:00.000Z",
        "atualizadoEm": "2026-01-02T12:00:00.000Z",
        "timeCasa": { "id": "33333333-3333-3333-3333-333333333333", "nome": "Corinthians","foto": null },
        "timeFora": { "id": "44444444-4444-4444-4444-444444444444", "nome": "São Paulo",  "foto": null }
      }
    ],
    "classificacoes": [
      {
        "campeonatoId": "7c6f8f1a-0b3e-4c1a-9d12-0ab4e1a93f01",
        "campeonatoNome": "Copa de Verão 2025",
        "tabela": [
          {
            "posicao": 1,
            "timeId": "11111111-1111-1111-1111-111111111111",
            "timeNome": "Flamengo",
            "timeFoto": null,
            "pontos": 16, "jogos": 6, "vitorias": 5, "empates": 1, "derrotas": 0,
            "golsPro": 15, "golsContra": 4, "saldoGols": 11,
            "cartoesAmarelos": 8, "cartoesVermelhos": 0,
            "chutesNoGol": 42, "posseBola": 58.3,
            "escanteios": 31, "faltas": 62,
            "defesasGoleiro": 18, "passesCompletos": 512, "impedimentos": 7
          },
          {
            "posicao": 2,
            "timeId": "22222222-2222-2222-2222-222222222222",
            "timeNome": "Palmeiras",
            "timeFoto": null,
            "pontos": 12, "jogos": 6, "vitorias": 4, "empates": 0, "derrotas": 2,
            "golsPro": 10, "golsContra": 6, "saldoGols": 4,
            "cartoesAmarelos": 10, "cartoesVermelhos": 1,
            "chutesNoGol": 33, "posseBola": 52.1,
            "escanteios": 24, "faltas": 71,
            "defesasGoleiro": 14, "passesCompletos": 488, "impedimentos": 5
          }
        ]
      }
    ]
  }
}
```

Headers relevantes: `Cache-Control: private, max-age=15`.

> Observação: cada objeto de `campeonatos` ainda inclui o campo `_count`
> (vem do spread do Prisma) — ele é redundante com `totalPartidas` e pode
> ser ignorado no front. Se incomodar, abrimos uma faxina no back.

### Campos derivados por campeonato

Para evitar N+1 no front (tela de Histórico), cada item de `dados.campeonatos`
inclui também:

| Campo                | Tipo              | Significado                                                                 |
|----------------------|-------------------|-----------------------------------------------------------------------------|
| `partidasConcluidas` | `number` (≥ 0)    | `COUNT(partida) WHERE campeonatoId = c.id AND status = 'CONCLUIDA'`         |
| `ultimaPartidaEm`    | `string \| null`  | `MAX(dataRealizacao)` entre as CONCLUIDAS (ISO-8601); `null` se nenhuma.    |

Presentes em **todos** os campeonatos (não só os FINALIZADOs). Campeonato sem
partidas concluídas → `partidasConcluidas: 0` e `ultimaPartidaEm: null`.
Implementação: `groupBy({ by: ["campeonatoId"], _count, _max })` —
**1 query extra** por request, independente do número de campeonatos.

---

## 2) `GET /api/ranking-global?tipo=PONTOS_CORRIDOS&temporada=2025`

```json
{
  "sucesso": true,
  "total": 4,
  "dados": [
    {
      "posicao": 1,
      "timeId": "11111111-1111-1111-1111-111111111111",
      "timeNome": "Flamengo",
      "timeFoto": null,
      "jogos": 14, "vitorias": 10, "empates": 2, "derrotas": 2,
      "golsPro": 32, "golsContra": 11, "saldoGols": 21,
      "pontos": 32,
      "campeonatos": 3,
      "aproveitamento": 0.7619
    },
    {
      "posicao": 2,
      "timeId": "22222222-2222-2222-2222-222222222222",
      "timeNome": "Palmeiras",
      "timeFoto": null,
      "jogos": 12, "vitorias": 8, "empates": 1, "derrotas": 3,
      "golsPro": 24, "golsContra": 13, "saldoGols": 11,
      "pontos": 25,
      "campeonatos": 2,
      "aproveitamento": 0.6944
    },
    {
      "posicao": 3,
      "timeId": "33333333-3333-3333-3333-333333333333",
      "timeNome": "Corinthians",
      "timeFoto": null,
      "jogos": 10, "vitorias": 3, "empates": 4, "derrotas": 3,
      "golsPro": 11, "golsContra": 12, "saldoGols": -1,
      "pontos": 13,
      "campeonatos": 2,
      "aproveitamento": 0.4333
    },
    {
      "posicao": 4,
      "timeId": "55555555-5555-5555-5555-555555555555",
      "timeNome": "Botafogo",
      "timeFoto": null,
      "jogos": 0, "vitorias": 0, "empates": 0, "derrotas": 0,
      "golsPro": 0, "golsContra": 0, "saldoGols": 0,
      "pontos": 0,
      "campeonatos": 0,
      "aproveitamento": 0
    }
  ]
}
```

Ordenação garantida: `pontos DESC, saldoGols DESC, golsPro DESC, timeNome ASC`.
Times sem partidas aparecem no fim com tudo zerado — **sempre incluídos**.

---

## 3) `GET /api/highlights`

```json
{
  "sucesso": true,
  "total": 6,
  "dados": [
    {
      "type": "WIN_STREAK",
      "title": "Melhor sequência de vitórias",
      "team": { "id": "11111111-1111-1111-1111-111111111111", "nome": "Flamengo", "foto": null },
      "value": "5 vitórias seguidas",
      "tone": "primary",
      "meta": { "streak": 5 }
    },
    {
      "type": "UNBEATEN",
      "title": "Time invicto",
      "team": { "id": "11111111-1111-1111-1111-111111111111", "nome": "Flamengo", "foto": null },
      "value": "14 jogos, 10V 2E",
      "tone": "primary",
      "meta": { "jogos": 14, "vitorias": 10, "empates": 2 }
    },
    {
      "type": "BEST_ATTACK",
      "title": "Melhor ataque",
      "team": { "id": "11111111-1111-1111-1111-111111111111", "nome": "Flamengo", "foto": null },
      "value": "32 gols em 14 jogos",
      "tone": "info",
      "meta": { "golsPro": 32, "jogos": 14 }
    },
    {
      "type": "BEST_DEFENSE",
      "title": "Melhor defesa",
      "team": { "id": "22222222-2222-2222-2222-222222222222", "nome": "Palmeiras", "foto": null },
      "value": "13 gols sofridos em 12 jogos",
      "tone": "info",
      "meta": { "golsContra": 13, "jogos": 12 }
    },
    {
      "type": "LOSS_STREAK",
      "title": "Sequência atual de derrotas",
      "team": { "id": "33333333-3333-3333-3333-333333333333", "nome": "Corinthians", "foto": null },
      "value": "3 derrotas seguidas",
      "tone": "danger",
      "meta": { "streak": 3 }
    },
    {
      "type": "BIGGEST_WIN",
      "title": "Maior goleada",
      "team": { "id": "11111111-1111-1111-1111-111111111111", "nome": "Flamengo", "foto": null },
      "value": "6 x 0",
      "tone": "warning",
      "meta": {
        "partidaId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa09",
        "golsPro": 6,
        "golsContra": 0,
        "adversarioId": "33333333-3333-3333-3333-333333333333"
      }
    }
  ]
}
```

Se nenhum time bate o critério mínimo (ex.: nenhuma sequência ≥ 2), o highlight
correspondente **não aparece** no array — `total` só conta os emitidos.

`tone` ∈ `"primary" | "danger" | "warning" | "info"` — pensado para você mapear
direto nas cores do tema.

---

## 4) `GET /api/times/11111111-1111-1111-1111-111111111111/stats`

```json
{
  "sucesso": true,
  "dados": {
    "time": {
      "id": "11111111-1111-1111-1111-111111111111",
      "nome": "Flamengo",
      "foto": null,
      "criadoEm": "2024-08-01T00:00:00.000Z",
      "atualizadoEm": "2024-08-01T00:00:00.000Z"
    },
    "jogos": 14,
    "vitorias": 10,
    "empates": 2,
    "derrotas": 2,
    "golsPro": 32,
    "golsContra": 11,
    "saldoGols": 21,
    "pontos": 32,
    "aproveitamento": 0.7619,
    "titulos": 1,
    "campeonatosDisputados": 3,
    "maiorSequenciaVitorias": 5,
    "maiorGoleadaAFavor": {
      "partidaId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa09",
      "golsPro": 6,
      "golsContra": 0,
      "adversarioId": "33333333-3333-3333-3333-333333333333",
      "adversario": {
        "id": "33333333-3333-3333-3333-333333333333",
        "nome": "Corinthians",
        "foto": null
      }
    },
    "maiorGoleadaSofrida": {
      "partidaId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa14",
      "golsPro": 0,
      "golsContra": 3,
      "adversarioId": "22222222-2222-2222-2222-222222222222",
      "adversario": {
        "id": "22222222-2222-2222-2222-222222222222",
        "nome": "Palmeiras",
        "foto": null
      }
    },
    "ultimasPartidas": [
      {
        "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01",
        "campeonatoId": "7c6f8f1a-0b3e-4c1a-9d12-0ab4e1a93f01",
        "timeCasaId": "11111111-1111-1111-1111-111111111111",
        "timeForaId": "22222222-2222-2222-2222-222222222222",
        "golsCasa": 3,
        "golsFora": 1,
        "dataRealizacao": "2026-04-18T19:30:00.000Z",
        "rodada": 6
      },
      {
        "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02",
        "campeonatoId": "7c6f8f1a-0b3e-4c1a-9d12-0ab4e1a93f01",
        "timeCasaId": "33333333-3333-3333-3333-333333333333",
        "timeForaId": "11111111-1111-1111-1111-111111111111",
        "golsCasa": 0,
        "golsFora": 2,
        "dataRealizacao": "2026-04-11T21:00:00.000Z",
        "rodada": 5
      }
    ]
  }
}
```

### Notas importantes para o front

1. **`ultimasPartidas` aqui é "light"**: vem direto do `teamStatsService` (`select`
   sem include) → contém apenas `id, campeonatoId, timeCasaId, timeForaId,
   golsCasa, golsFora, dataRealizacao, rodada`. Nada de `timeCasa`/`timeFora`
   hidratados, nem status nem estatísticas. Se a tela precisar disso, ou (a) a
   gente hidrata no back nesse endpoint ou (b) o front resolve pelo map de times
   que já veio no `/dashboard`.
2. `aproveitamento` vem arredondado a 4 casas no back (`0.7619`) — não faça
   `toFixed` em cima, usa como está.
3. `maiorGoleadaAFavor`/`maiorGoleadaSofrida` podem ser `null` (time sem
   partidas CONCLUIDAS).
4. O `time` base vem do `findUnique` no Prisma — todos os campos do modelo
   `Time` (inclusive `criadoEm`/`atualizadoEm`).
