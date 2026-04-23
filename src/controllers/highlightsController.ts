// src/controllers/highlightsController.ts
// GET /highlights — destaques automáticos escopados ao usuário.

import type { Request, Response, NextFunction } from "express";
import { ZodError, z } from "zod";
import { calcularStatsTimes } from "../services/teamStatsService.js";
import { calcularHighlights } from "../services/highlightsService.js";
import { assertCampeonatoOwnership } from "../services/authorizationService.js";

const highlightsQuerySchema = z.object({
  campeonatoId: z.string().uuid().optional(),
  desde:        z.preprocess((v) => (v === "" ? undefined : v), z.coerce.date().optional()),
  ate:          z.preprocess((v) => (v === "" ? undefined : v), z.coerce.date().optional()),
  temporada:    z.string().optional(),
});

export async function getHighlights(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const parsed = highlightsQuerySchema.parse(req.query);

    if (parsed.campeonatoId) {
      await assertCampeonatoOwnership(parsed.campeonatoId, userId);
    }

    const stats = await calcularStatsTimes({
      userId,
      desde: parsed.desde,
      ate:   parsed.ate,
      campeonatoIds: parsed.campeonatoId ? [parsed.campeonatoId] : undefined,
      temporada: parsed.temporada,
    });

    const highlights = calcularHighlights(stats);
    res.json({ sucesso: true, total: highlights.length, dados: highlights });
  } catch (err) {
    if (err instanceof ZodError) {
      const detalhes = err.issues.map((i) => ({ campo: i.path.join("."), mensagem: i.message }));
      res.status(400).json({ sucesso: false, erro: "Parâmetros inválidos", detalhes });
      return;
    }
    next(err);
  }
}
