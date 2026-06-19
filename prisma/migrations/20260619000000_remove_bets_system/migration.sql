-- Remove o sistema de carteira/aposta (substituído pelo motor de odds).
-- Mantém o enum RoleGlobal e a coluna users.role.

-- DropTable
DROP TABLE IF EXISTS "apostas";
DROP TABLE IF EXISTS "carteiras_bet";

-- DropEnum
DROP TYPE IF EXISTS "TipoAposta";
DROP TYPE IF EXISTS "ResultadoPartida";
DROP TYPE IF EXISTS "StatusAposta";
