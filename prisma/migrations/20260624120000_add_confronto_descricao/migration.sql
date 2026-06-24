-- CreateTable
-- Cache da descrição "engraçada" de um confronto (head-to-head) entre dois times,
-- gerada por IA (Groq) e cacheada POR PAR (chave = par ordenado por id).
CREATE TABLE "confronto_descricoes" (
    "id" TEXT NOT NULL,
    "timeMenorId" TEXT NOT NULL,
    "timeMaiorId" TEXT NOT NULL,
    "texto" TEXT,
    "fonte" TEXT,
    "hash" TEXT,
    "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "confronto_descricoes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "confronto_descricoes_timeMenorId_timeMaiorId_key" ON "confronto_descricoes"("timeMenorId", "timeMaiorId");
