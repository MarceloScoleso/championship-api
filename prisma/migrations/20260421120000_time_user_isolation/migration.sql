-- Migration: isolamento multi-tenant da tabela `times`
--
-- Antes: tabela `times` era global — qualquer usuário via/editava/deletava times de qualquer outro.
-- Depois: cada Time pertence a um User. Listagem e mutações são escopadas por userId.
--
-- Estratégia de backfill (Opção A):
--   1. Para cada time existente: atribui ao User dono do PRIMEIRO campeonato em que o time foi inscrito
--      (ordenado por inscritoEm ASC).
--   2. Times "órfãos" (não estão em nenhum campeonato): atribuídos ao User mais antigo (criadoEm ASC).
--   3. Se não houver nenhum User cadastrado, esses órfãos são deletados (caso impossível em produção,
--      mas evita migration pendurada se alguém tentar rodar em DB vazio).

-- 1. coluna nullable temporária
ALTER TABLE "times" ADD COLUMN "userId" TEXT;

-- 2. backfill via primeiro campeonato em que o time aparece
UPDATE "times" t
SET "userId" = sub.user_id
FROM (
  SELECT DISTINCT ON (ct."timeId") ct."timeId", c."userId" AS user_id
  FROM "campeonato_times" ct
  JOIN "campeonatos" c ON c."id" = ct."campeonatoId"
  ORDER BY ct."timeId", ct."inscritoEm" ASC
) sub
WHERE t."id" = sub."timeId" AND t."userId" IS NULL;

-- 3a. limpa órfãos se não houver users (DB vazio)
DELETE FROM "times"
WHERE "userId" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "users");

-- 3b. backfill de órfãos para o user mais antigo
UPDATE "times"
SET "userId" = (SELECT "id" FROM "users" ORDER BY "criadoEm" ASC LIMIT 1)
WHERE "userId" IS NULL;

-- 4. trava NOT NULL
ALTER TABLE "times" ALTER COLUMN "userId" SET NOT NULL;

-- 5. foreign key (cascade ao deletar user)
ALTER TABLE "times"
  ADD CONSTRAINT "times_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- 6. índice para listagem por owner
CREATE INDEX "times_userId_idx" ON "times" ("userId");
