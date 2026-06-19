// src/middlewares/requireAuth.ts
// Middleware de autenticação JWT.
//
// Injeta req.user = { id, email } quando válido.
// Lança 401 com mensagem genérica — não revela detalhes do erro JWT.
 
import type { Request, Response, NextFunction } from "express";
import { verificarToken } from "../services/authService.js";
import { logger } from "../lib/logger.js";
import prisma from "../lib/prisma.js";

function rejeitar(res: Response): void {
  res.status(401).json({
    sucesso: false,
    codigo:  "UNAUTHORIZED",
    erro:    "Token inválido ou expirado",
  });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;

  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({
      sucesso: false,
      codigo:  "UNAUTHORIZED",
      erro:    "Token de autenticação não fornecido",
    });
    return;
  }

  const token = header.slice(7); // remove "Bearer "

  try {
    const payload = verificarToken(token);

    // Confere tokenVersion: invalida tokens emitidos antes de troca/redefinição de senha.
    // role lida fresca do banco — revogar cargo especial tem efeito imediato.
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, email: true, fotoPerfil: true, role: true, tokenVersion: true },
    });

    if (!user || user.tokenVersion !== payload.tokenVersion) {
      logger.warn("Token com tokenVersion divergente", { userId: payload.userId, path: req.path });
      rejeitar(res);
      return;
    }

    req.user = { id: user.id, email: user.email, fotoPerfil: user.fotoPerfil, role: user.role };
    next();
  } catch {
    logger.warn("Token inválido recebido", { path: req.path });
    rejeitar(res);
  }
}
 