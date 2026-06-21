-- Recuperação de senha passa a usar código OTP (hash) consultado por usuário,
-- em vez de um token único embutido em URL. Removemos a unicidade do token
-- (dois usuários podem ter o mesmo código de 6 dígitos) e indexamos por userId.

DROP INDEX "password_reset_tokens_token_key";

CREATE INDEX "password_reset_tokens_userId_idx" ON "password_reset_tokens"("userId");
