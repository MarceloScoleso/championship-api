-- CreateEnum
CREATE TYPE "TipoDesempate" AS ENUM ('PRORROGACAO', 'GOL_DE_OURO', 'PENALTIS', 'DECISAO_MANUAL');

-- AlterTable
ALTER TABLE "partidas" ADD COLUMN     "golsCasaProrrogacao" INTEGER,
ADD COLUMN     "golsForaProrrogacao" INTEGER,
ADD COLUMN     "penaltisCasa" INTEGER,
ADD COLUMN     "penaltisFora" INTEGER,
ADD COLUMN     "tipoDesempate" "TipoDesempate",
ADD COLUMN     "vencedorId" TEXT;
