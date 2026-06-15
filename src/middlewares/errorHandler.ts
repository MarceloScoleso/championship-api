// src/middlewares/errorHandler.ts
// Middleware centralizado de tratamento de erros.
//
// Em Express, middlewares com 4 parâmetros (err, req, res, next) são
// tratados automaticamente como error handlers.
// Centralizar aqui evita try/catch repetitivo em todos os controllers.
 
import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { AppError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";

// Formato padrão de resposta de erro da API
interface ErrorResponse {
  sucesso: false;
  erro: string;
  codigo?: string;
  detalhes?: unknown;
}
 
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction // Prefixo _ indica parâmetro obrigatório não utilizado
): void {
  // Loga apenas metadados seguros via logger estruturado.
  // NUNCA o body/headers (PII: email, senha) nem a URL com query (pode conter ?token=).
  if (err instanceof Error) {
    logger.error("Erro na requisição", {
      nome:     err.name,
      mensagem: err.message,
      codigo:   (err as { code?: string }).code,
      method:   req.method,
      path:     req.path,
      ...(process.env.NODE_ENV === "development" ? { stack: err.stack } : {}),
    });
  } else {
    logger.error("Erro não-Error na requisição", { method: req.method, path: req.path });
  }
 
  // ── Erro de validação do Zod ──────────────────────────────────────────
  // Acontece quando req.body não passa no schema de validação
  if (err instanceof ZodError) {
    const detalhes = err.issues.map((e) => ({
      campo: e.path.join("."),
      mensagem: e.message,
    }));
 
    res.status(400).json({
      sucesso: false,
      erro: "Dados inválidos na requisição",
      detalhes,
    } satisfies ErrorResponse & { detalhes: unknown });
    return;
  }
 
  // ── Erros do Prisma ───────────────────────────────────────────────────
 
  // P2002: violação de unique constraint (ex: nome duplicado)
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      res.status(409).json({
        sucesso: false,
        erro: "Registro duplicado — já existe um registro com esses dados",
      } satisfies ErrorResponse);
      return;
    }
 
    // P2025: registro não encontrado (ex: update/delete de ID inexistente)
    if (err.code === "P2025") {
      res.status(404).json({
        sucesso: false,
        erro: "Registro não encontrado",
      } satisfies ErrorResponse);
      return;
    }
 
    // P2003: violação de foreign key (ex: timeId inválido ao inscrever)
    if (err.code === "P2003") {
      res.status(400).json({
        sucesso: false,
        erro: "Referência inválida — um dos IDs fornecidos não existe",
      } satisfies ErrorResponse);
      return;
    }
  }
 
  // ── Erros de conexão com o banco ──────────────────────────────────────
  if (err instanceof Prisma.PrismaClientInitializationError) {
    res.status(503).json({
      sucesso: false,
      erro: "Serviço temporariamente indisponível — falha na conexão com o banco",
    } satisfies ErrorResponse);
    return;
  }

  // ── Erros de domínio (BadRequest, NotFound, Conflict, Integrity) ──────
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      sucesso: false,
      codigo:  err.code,
      erro:    err.message,
    } satisfies ErrorResponse);
    return;
  }

  // ── Erro genérico ─────────────────────────────────────────────────────
  // Nunca expõe detalhes internos em produção
  const mensagem =
    process.env.NODE_ENV === "development" && err instanceof Error
      ? err.message
      : "Erro interno do servidor";
 
  res.status(500).json({
    sucesso: false,
    erro: mensagem,
  } satisfies ErrorResponse);
}
 
// ── Middleware 404 ────────────────────────────────────────────────────────
// Captura rotas que não existem
export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    sucesso: false,
    erro: `Rota não encontrada: ${req.method} ${req.path}`,
  } satisfies ErrorResponse);
}