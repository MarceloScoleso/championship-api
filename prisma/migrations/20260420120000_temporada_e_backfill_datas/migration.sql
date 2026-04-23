-- Migration: temporada + backfill de dataRealizacao
--
-- 1. Adiciona coluna `temporada` (nullable) em campeonatos.
-- 2. Faz backfill com YEAR(criadoEm) como string (ex.: "2025").
-- 3. Backfill de `dataRealizacao` para partidas CONCLUIDAS antigas
--    (que foram criadas antes de exigirmos a data ao registrar resultado).
--    Fallback: usa `atualizadoEm` — é o melhor proxy disponível, já que
--    o status mudou para CONCLUIDA quando a partida foi finalizada.
-- 4. Índices auxiliares para consultas agregadas (dashboard, ranking).

-- 1. coluna temporada
ALTER TABLE "campeonatos"
  ADD COLUMN "temporada" TEXT;

-- 2. backfill temporada = ano de criacao
UPDATE "campeonatos"
SET "temporada" = EXTRACT(YEAR FROM "criadoEm")::TEXT
WHERE "temporada" IS NULL;

-- 3. backfill de dataRealizacao em partidas concluidas
UPDATE "partidas"
SET "dataRealizacao" = "atualizadoEm"
WHERE "status" = 'CONCLUIDA' AND "dataRealizacao" IS NULL;

-- 4. indices uteis para listagens e agregacoes
CREATE INDEX IF NOT EXISTS "partidas_campeonatoId_status_dataRealizacao_idx"
  ON "partidas" ("campeonatoId", "status", "dataRealizacao");

CREATE INDEX IF NOT EXISTS "partidas_status_dataRealizacao_idx"
  ON "partidas" ("status", "dataRealizacao");

CREATE INDEX IF NOT EXISTS "partidas_status_dataPrevista_idx"
  ON "partidas" ("status", "dataPrevista");

CREATE INDEX IF NOT EXISTS "campeonatos_userId_temporada_idx"
  ON "campeonatos" ("userId", "temporada");
