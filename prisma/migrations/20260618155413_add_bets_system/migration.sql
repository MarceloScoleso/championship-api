-- CreateEnum
CREATE TYPE "TipoAposta" AS ENUM ('RESULTADO', 'PLACAR_EXATO', 'CAMPEAO');

-- CreateEnum
CREATE TYPE "ResultadoPartida" AS ENUM ('CASA', 'EMPATE', 'FORA');

-- CreateEnum
CREATE TYPE "StatusAposta" AS ENUM ('ABERTA', 'GANHA', 'PERDIDA', 'ANULADA');

-- CreateTable
CREATE TABLE "carteiras_bet" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "saldo" INTEGER NOT NULL DEFAULT 1000,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "carteiras_bet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "apostas" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tipo" "TipoAposta" NOT NULL,
    "valor" INTEGER NOT NULL,
    "odd" DOUBLE PRECISION NOT NULL,
    "retorno" INTEGER NOT NULL,
    "status" "StatusAposta" NOT NULL DEFAULT 'ABERTA',
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvidoEm" TIMESTAMP(3),
    "partidaId" TEXT,
    "campeonatoId" TEXT,
    "palpiteResultado" "ResultadoPartida",
    "palpiteGolsCasa" INTEGER,
    "palpiteGolsFora" INTEGER,
    "palpiteCampeaoId" TEXT,

    CONSTRAINT "apostas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "carteiras_bet_userId_key" ON "carteiras_bet"("userId");

-- CreateIndex
CREATE INDEX "apostas_userId_idx" ON "apostas"("userId");

-- CreateIndex
CREATE INDEX "apostas_partidaId_idx" ON "apostas"("partidaId");

-- CreateIndex
CREATE INDEX "apostas_campeonatoId_idx" ON "apostas"("campeonatoId");

-- AddForeignKey
ALTER TABLE "carteiras_bet" ADD CONSTRAINT "carteiras_bet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apostas" ADD CONSTRAINT "apostas_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apostas" ADD CONSTRAINT "apostas_partidaId_fkey" FOREIGN KEY ("partidaId") REFERENCES "partidas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apostas" ADD CONSTRAINT "apostas_campeonatoId_fkey" FOREIGN KEY ("campeonatoId") REFERENCES "campeonatos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apostas" ADD CONSTRAINT "apostas_palpiteCampeaoId_fkey" FOREIGN KEY ("palpiteCampeaoId") REFERENCES "times"("id") ON DELETE SET NULL ON UPDATE CASCADE;
