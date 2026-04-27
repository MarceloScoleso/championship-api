import { Router } from "express";
import { validate }     from "../middlewares/validate.js";
import { requireAuth }  from "../middlewares/requireAuth.js";
import { createRateLimiter } from "../lib/rateLimiter.js";
import { register, login, me, esqueciSenha, redefinirSenha, alterarSenha } from "../controllers/authController.js";
import { z } from "zod";

const router = Router();

const credenciaisSchema = z.object({
  email: z.string().email("Email inválido").toLowerCase().trim(),
  senha: z.string().min(8, "Senha deve ter ao menos 8 caracteres"),
});

const esqueciSenhaSchema = z.object({
  email: z.string().email("Email inválido").toLowerCase().trim(),
});

const redefinirSenhaSchema = z.object({
  token:     z.string().min(1, "Token obrigatório"),
  novaSenha: z.string().min(8, "Senha deve ter ao menos 8 caracteres"),
});

const alterarSenhaSchema = z.object({
  senhaAtual: z.string().min(1, "Senha atual obrigatória"),
  novaSenha:  z.string().min(8, "Nova senha deve ter ao menos 8 caracteres"),
});

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Muitas tentativas de autenticação. Aguarde 15 minutos.",
});

router.post("/register",       authLimiter, validate(credenciaisSchema),    register);
router.post("/login",          authLimiter, validate(credenciaisSchema),    login);
router.get("/me",              requireAuth,                                  me);
router.post("/esqueci-senha",  authLimiter, validate(esqueciSenhaSchema),   esqueciSenha);
router.post("/redefinir-senha", authLimiter, validate(redefinirSenhaSchema),  redefinirSenha);
router.post("/alterar-senha",  requireAuth, validate(alterarSenhaSchema),   alterarSenha);

export default router;