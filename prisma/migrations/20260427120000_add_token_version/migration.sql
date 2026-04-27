-- Migration: token versioning para invalidação de JWT.
--
-- Antes: alterar/redefinir senha não invalida tokens emitidos antes da troca.
-- Depois: cada User tem tokenVersion. JWTs incluem o version no payload.
-- requireAuth compara com o valor atual; se divergir, token é rejeitado.
-- alterarSenha e redefinirSenha incrementam tokenVersion na mesma transação
-- da troca de senha, fazendo com que todos os tokens antigos virem inválidos.

ALTER TABLE "users" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
