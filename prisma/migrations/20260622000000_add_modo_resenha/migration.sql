-- AlterTable
-- Modo resenha (motor de odds / card compartilhável) é definido na criação do
-- campeonato e é imutável depois. Campeonatos legados ficam com false.
ALTER TABLE "campeonatos" ADD COLUMN "modoResenha" BOOLEAN NOT NULL DEFAULT false;
