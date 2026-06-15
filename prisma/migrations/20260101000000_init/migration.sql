-- CreateEnum
CREATE TYPE "TipoCampeonato" AS ENUM ('PONTOS_CORRIDOS', 'MATA_MATA', 'MISTO');

-- CreateEnum
CREATE TYPE "StatusCampeonato" AS ENUM ('RASCUNHO', 'EM_ANDAMENTO', 'FINALIZADO');

-- CreateEnum
CREATE TYPE "FormatoMataMata" AS ENUM ('JOGO_UNICO', 'IDA_E_VOLTA');

-- CreateEnum
CREATE TYPE "StatusPartida" AS ENUM ('PENDENTE', 'CONCLUIDA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "FaseMataMata" AS ENUM ('OITAVAS', 'QUARTAS', 'SEMI', 'TERCEIRO_LUGAR', 'FINAL');

-- CreateEnum
CREATE TYPE "RoleCampeonato" AS ENUM ('OWNER', 'ADMIN', 'VIEWER');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "fotoPerfil" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tokenVersion" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campeonatos" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" "TipoCampeonato" NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,
    "campeaoId" TEXT,
    "userId" TEXT NOT NULL,
    "classificadosPorGrupo" INTEGER NOT NULL DEFAULT 2,
    "formatoMataMata" "FormatoMataMata" NOT NULL DEFAULT 'JOGO_UNICO',
    "status" "StatusCampeonato" NOT NULL DEFAULT 'RASCUNHO',
    "sorteioSeed" TEXT NOT NULL,
    "criteriosDesempate" JSONB,
    "temporada" TEXT,

    CONSTRAINT "campeonatos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campeonato_users" (
    "userId" TEXT NOT NULL,
    "campeonatoId" TEXT NOT NULL,
    "role" "RoleCampeonato" NOT NULL DEFAULT 'VIEWER',

    CONSTRAINT "campeonato_users_pkey" PRIMARY KEY ("userId","campeonatoId")
);

-- CreateTable
CREATE TABLE "times" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "foto" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "times_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campeonato_times" (
    "campeonatoId" TEXT NOT NULL,
    "timeId" TEXT NOT NULL,
    "inscritoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cartoesAmarelos" INTEGER NOT NULL DEFAULT 0,
    "cartoesVermelhos" INTEGER NOT NULL DEFAULT 0,
    "chutesNoGol" INTEGER NOT NULL DEFAULT 0,
    "derrotas" INTEGER NOT NULL DEFAULT 0,
    "empates" INTEGER NOT NULL DEFAULT 0,
    "escanteios" INTEGER NOT NULL DEFAULT 0,
    "faltas" INTEGER NOT NULL DEFAULT 0,
    "golsContra" INTEGER NOT NULL DEFAULT 0,
    "golsPro" INTEGER NOT NULL DEFAULT 0,
    "grupoId" TEXT,
    "jogos" INTEGER NOT NULL DEFAULT 0,
    "pontos" INTEGER NOT NULL DEFAULT 0,
    "posseBola" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "saldoGols" INTEGER NOT NULL DEFAULT 0,
    "vitorias" INTEGER NOT NULL DEFAULT 0,
    "defesasGoleiro" INTEGER NOT NULL DEFAULT 0,
    "impedimentos" INTEGER NOT NULL DEFAULT 0,
    "passesCompletos" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "campeonato_times_pkey" PRIMARY KEY ("campeonatoId","timeId")
);

-- CreateTable
CREATE TABLE "grupos" (
    "id" TEXT NOT NULL,
    "campeonatoId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,

    CONSTRAINT "grupos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partidas" (
    "id" TEXT NOT NULL,
    "campeonatoId" TEXT NOT NULL,
    "status" "StatusPartida" NOT NULL DEFAULT 'PENDENTE',
    "timeCasaId" TEXT NOT NULL,
    "timeForaId" TEXT NOT NULL,
    "golsCasa" INTEGER,
    "golsFora" INTEGER,
    "rodada" INTEGER,
    "faseMataMata" "FaseMataMata",
    "jogo" INTEGER,
    "idaId" TEXT,
    "grupoId" TEXT,
    "estatisticaCasaId" TEXT,
    "estatisticaForaId" TEXT,
    "dataPrevista" TIMESTAMP(3),
    "dataRealizacao" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partidas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estatisticas_partida" (
    "id" TEXT NOT NULL,
    "timeId" TEXT NOT NULL,
    "chutesTotais" INTEGER,
    "chutesNoGol" INTEGER,
    "posseBola" DOUBLE PRECISION,
    "faltas" INTEGER,
    "escanteios" INTEGER,
    "cartoesAmarelos" INTEGER,
    "cartoesVermelhos" INTEGER,
    "defesasGoleiro" INTEGER,
    "passesCompletos" INTEGER,
    "impedimentos" INTEGER,

    CONSTRAINT "estatisticas_partida_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "logs_partida" (
    "id" TEXT NOT NULL,
    "partidaId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "antes" JSONB NOT NULL,
    "depois" JSONB NOT NULL,
    "alteradoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "logs_partida_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "classificacao_snapshots" (
    "id" TEXT NOT NULL,
    "campeonatoId" TEXT NOT NULL,
    "grupoId" TEXT,
    "dados" JSONB NOT NULL,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "classificacao_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_key" ON "password_reset_tokens"("token");

-- CreateIndex
CREATE INDEX "times_userId_idx" ON "times"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "partidas_estatisticaCasaId_key" ON "partidas"("estatisticaCasaId");

-- CreateIndex
CREATE UNIQUE INDEX "partidas_estatisticaForaId_key" ON "partidas"("estatisticaForaId");

-- CreateIndex
CREATE INDEX "logs_partida_partidaId_idx" ON "logs_partida"("partidaId");

-- CreateIndex
CREATE UNIQUE INDEX "classificacao_snapshots_campeonatoId_grupoId_key" ON "classificacao_snapshots"("campeonatoId", "grupoId");

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campeonatos" ADD CONSTRAINT "campeonatos_campeaoId_fkey" FOREIGN KEY ("campeaoId") REFERENCES "times"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campeonatos" ADD CONSTRAINT "campeonatos_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campeonato_users" ADD CONSTRAINT "campeonato_users_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campeonato_users" ADD CONSTRAINT "campeonato_users_campeonatoId_fkey" FOREIGN KEY ("campeonatoId") REFERENCES "campeonatos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "times" ADD CONSTRAINT "times_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campeonato_times" ADD CONSTRAINT "campeonato_times_campeonatoId_fkey" FOREIGN KEY ("campeonatoId") REFERENCES "campeonatos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campeonato_times" ADD CONSTRAINT "campeonato_times_grupoId_fkey" FOREIGN KEY ("grupoId") REFERENCES "grupos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campeonato_times" ADD CONSTRAINT "campeonato_times_timeId_fkey" FOREIGN KEY ("timeId") REFERENCES "times"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_campeonatoId_fkey" FOREIGN KEY ("campeonatoId") REFERENCES "campeonatos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partidas" ADD CONSTRAINT "partidas_campeonatoId_fkey" FOREIGN KEY ("campeonatoId") REFERENCES "campeonatos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partidas" ADD CONSTRAINT "partidas_estatisticaCasaId_fkey" FOREIGN KEY ("estatisticaCasaId") REFERENCES "estatisticas_partida"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partidas" ADD CONSTRAINT "partidas_estatisticaForaId_fkey" FOREIGN KEY ("estatisticaForaId") REFERENCES "estatisticas_partida"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partidas" ADD CONSTRAINT "partidas_grupoId_fkey" FOREIGN KEY ("grupoId") REFERENCES "grupos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "logs_partida" ADD CONSTRAINT "logs_partida_partidaId_fkey" FOREIGN KEY ("partidaId") REFERENCES "partidas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "classificacao_snapshots" ADD CONSTRAINT "classificacao_snapshots_campeonatoId_fkey" FOREIGN KEY ("campeonatoId") REFERENCES "campeonatos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

