// src/controllers/oddsController.ts
// Controller do motor de odds — apenas HTTP. Acesso restrito a BETA/ADMIN
// pelo requireRole na rota.

import type { Request, Response, NextFunction } from "express";
import { calcularOddsCampeonato } from "../services/oddsService.js";
import { oddsQuerySchema } from "../types/schemas.js";

// ── GET /odds/campeonatos/:id ─────────────────────────────────
// Retorna odds de todos os confrontos pendentes (ou de uma rodada via ?rodada=)
// e as odds do campeão. O app monta o card a partir disto.
export async function getOddsCampeonato(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params as { id: string };
    const { rodada } = oddsQuerySchema.parse(req.query);

    const dados = await calcularOddsCampeonato(id, req.user!.id, rodada);
    res.json({ sucesso: true, dados });
  } catch (err) { next(err); }
}
