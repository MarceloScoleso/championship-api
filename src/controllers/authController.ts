// src/controllers/authController.ts
// Controller de autenticação — apenas HTTP, sem lógica de negócio.
 
import type { Request, Response, NextFunction } from "express";
import * as authService from "../services/authService.js";
import prisma from "../lib/prisma.js";
 
// ── POST /auth/register ───────────────────────────────────────
export async function register(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, senha } = res.locals.body as { email: string; senha: string };
    const resultado = await authService.registrar(email, senha);
 
    res.status(201).json({
      sucesso: true,
      dados:   resultado,
      mensagem: "Conta criada com sucesso",
    });
  } catch (err) { next(err); }
}
 
// ── POST /auth/login ──────────────────────────────────────────
export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, senha } = res.locals.body as { email: string; senha: string };
    const resultado = await authService.login(email, senha);
 
    res.json({
      sucesso: true,
      dados:   resultado,
    });
  } catch (err) { next(err); }
}
 
// ── GET /auth/me ──────────────────────────────────────────────
export async function me(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await prisma.user.findUnique({
      where:  { id: req.user!.id },
      select: { id: true, email: true, fotoPerfil: true, role: true, criadoEm: true },
    });
    res.json({ sucesso: true, dados: user });
  } catch (err) { next(err); }
}

// ── POST /auth/esqueci-senha ──────────────────────────────────
export async function esqueciSenha(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email } = res.locals.body as { email: string };
    await authService.esquecerSenha(email);

    // Sempre retorna 200 — não confirma se o email existe
    res.json({
      sucesso: true,
      mensagem: "Se esse email estiver cadastrado, você receberá as instruções em breve.",
    });
  } catch (err) { next(err); }
}

// ── POST /auth/verificar-codigo ───────────────────────────────
export async function verificarCodigo(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, codigo } = res.locals.body as { email: string; codigo: string };
    await authService.verificarCodigoReset(email, codigo);

    // Checagem não-destrutiva: o código continua válido para redefinir-senha.
    res.json({ sucesso: true });
  } catch (err) { next(err); }
}

// ── POST /auth/redefinir-senha ────────────────────────────────
export async function redefinirSenha(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, codigo, novaSenha } = res.locals.body as { email: string; codigo: string; novaSenha: string };
    await authService.redefinirSenha(email, codigo, novaSenha);

    res.json({
      sucesso: true,
      mensagem: "Senha redefinida com sucesso.",
    });
  } catch (err) { next(err); }
}

// ── POST /auth/alterar-senha ──────────────────────────────────
export async function alterarSenha(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { senhaAtual, novaSenha } = res.locals.body as { senhaAtual: string; novaSenha: string };
    const { token } = await authService.alterarSenha(req.user!.id, senhaAtual, novaSenha);

    // Token novo: o JWT antigo foi invalidado pela bump de tokenVersion.
    res.json({
      sucesso: true,
      dados:    { token },
      mensagem: "Senha alterada com sucesso.",
    });
  } catch (err) { next(err); }
}