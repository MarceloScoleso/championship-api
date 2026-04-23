// src/middlewares/requireAuthSSE.ts
// Variante do requireAuth que também aceita o token via ?token=... na query.
//
// Motivação: a API nativa EventSource do browser NÃO envia headers
// customizados (inclusive Authorization). Para SSE precisamos de um
// canal alternativo. Clientes baseados em fetch podem continuar usando
// o header — ambos os modos são aceitos.

import type { Request, Response, NextFunction } from "express";
import { verificarToken } from "../services/authService.js";
import { logger } from "../lib/logger.js";

export function requireAuthSSE(req: Request, res: Response, next: NextFunction): void {
  let token: string | undefined;

  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) token = header.slice(7);
  if (!token && typeof req.query.token === "string") token = req.query.token;

  if (!token) {
    res.status(401).json({ sucesso: false, codigo: "UNAUTHORIZED", erro: "Token de autenticação não fornecido" });
    return;
  }

  try {
    const payload = verificarToken(token);
    req.user = { id: payload.userId, email: payload.email, fotoPerfil: null };
    next();
  } catch {
    logger.warn("Token SSE inválido", { path: req.path });
    res.status(401).json({ sucesso: false, codigo: "UNAUTHORIZED", erro: "Token inválido ou expirado" });
  }
}
