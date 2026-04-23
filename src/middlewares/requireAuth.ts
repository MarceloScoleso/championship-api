// src/middlewares/requireAuth.ts
// Middleware de autenticação JWT.
//
// Injeta req.user = { id, email } quando válido.
// Lança 401 com mensagem genérica — não revela detalhes do erro JWT.
 
import type { Request, Response, NextFunction } from "express";
import { verificarToken } from "../services/authService.js";
import { logger } from "../lib/logger.js";
 
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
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
    req.user = { id: payload.userId, email: payload.email, fotoPerfil: null };
    next();
  } catch {
    // Log sem stack trace — falha de auth é comum e não é bug
    logger.warn("Token inválido recebido", { path: req.path });
    res.status(401).json({
      sucesso: false,
      codigo:  "UNAUTHORIZED",
      erro:    "Token inválido ou expirado",
    });
  }
}
 