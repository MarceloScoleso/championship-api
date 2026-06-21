import { Router } from "express";
import { validate }     from "../middlewares/validate.js";
import { requireAuth }  from "../middlewares/requireAuth.js";
import { createRateLimiter } from "../lib/rateLimiter.js";
import { register, login, me, esqueciSenha, verificarCodigo, redefinirSenha, alterarSenha } from "../controllers/authController.js";
import { z } from "zod";

const router = Router();

const emailSchema = z.string().email("Email inválido").toLowerCase().trim();

// Política de senha forte — usada em cadastro e troca/redefinição.
// max(72): bcrypt só considera os primeiros 72 bytes; truncar silenciosamente é
// surpreendente e abre espaço para senhas longas inúteis (e DoS de hash).
const senhaForte = z
  .string()
  .min(8, "Senha deve ter ao menos 8 caracteres")
  .max(72, "Senha deve ter no máximo 72 caracteres")
  .regex(/[a-z]/, "Inclua ao menos uma letra minúscula")
  .regex(/[A-Z]/, "Inclua ao menos uma letra maiúscula")
  .regex(/[0-9]/, "Inclua ao menos um número");

// Cadastro: exige senha forte.
const registerSchema = z.object({ email: emailSchema, senha: senhaForte });

// Login: não reaplica a política (não vaza as regras nem bloqueia contas
// legadas com senha que não atende à política atual). Só valida presença.
const loginSchema = z.object({
  email: emailSchema,
  senha: z.string().min(1, "Senha obrigatória"),
});

const esqueciSenhaSchema = z.object({ email: emailSchema });

const codigoSchema = z.string().trim().regex(/^\d{6}$/, "Código deve ter 6 dígitos");

const verificarCodigoSchema = z.object({
  email:  emailSchema,
  codigo: codigoSchema,
});

const redefinirSenhaSchema = z.object({
  email:     emailSchema,
  codigo:    codigoSchema,
  novaSenha: senhaForte,
});

const alterarSenhaSchema = z.object({
  senhaAtual: z.string().min(1, "Senha atual obrigatória"),
  novaSenha:  senhaForte,
});

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Muitas tentativas de autenticação. Aguarde 15 minutos.",
});

router.post("/register",       authLimiter, validate(registerSchema),       register);
router.post("/login",          authLimiter, validate(loginSchema),          login);
router.get("/me",              requireAuth,                                  me);
router.post("/esqueci-senha",  authLimiter, validate(esqueciSenhaSchema),   esqueciSenha);
router.post("/verificar-codigo", authLimiter, validate(verificarCodigoSchema), verificarCodigo);
router.post("/redefinir-senha", authLimiter, validate(redefinirSenhaSchema),  redefinirSenha);
router.post("/alterar-senha",  requireAuth, validate(alterarSenhaSchema),   alterarSenha);

export default router;