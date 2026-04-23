// src/middlewares/requestLogger.ts
// Loga cada requisição com método, path, userId e tempo de resposta.
// Deve ser o PRIMEIRO middleware na cadeia (antes de rotas).
 
import type { Request, Response, NextFunction } from "express";
import { logger } from "../lib/logger.js";
 
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const inicio = Date.now();
 
  // Loga ao terminar — tem acesso ao status code e tempo real
  res.on("finish", () => {
    const duracao = Date.now() - inicio;
    const nivel = res.statusCode >= 500 ? "error"
                : res.statusCode >= 400 ? "warn"
                : "info";
 
    logger[nivel](`${req.method} ${req.path}`, {
      method:     req.method,
      path:       req.path,
      status:     res.statusCode,
      duracaoMs:  duracao,
      userId:     req.user?.id ?? "anon",
      ip:         req.ip,
    });
  });
 
  next();
}