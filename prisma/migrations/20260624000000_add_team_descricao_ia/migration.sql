-- AlterTable
-- Descrição "engraçada" da carreira do time, gerada por IA (Gemini Flash) e
-- cacheada no banco. `descricaoIAHash` guarda o hash do estado relevante (números
-- de carreira); enquanto bater, servimos o texto cacheado sem chamar a IA.
ALTER TABLE "times" ADD COLUMN "descricaoIA" TEXT;
ALTER TABLE "times" ADD COLUMN "descricaoIAFonte" TEXT;
ALTER TABLE "times" ADD COLUMN "descricaoIAHash" TEXT;
ALTER TABLE "times" ADD COLUMN "descricaoIAEm" TIMESTAMP(3);
