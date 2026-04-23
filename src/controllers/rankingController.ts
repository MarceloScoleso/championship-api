// src/controllers/rankingController.ts
// Ranking cumulativo de todos os times do usuário, com filtros.
// Reusa calcularStatsTimes + compararRanking — O(1) queries ao banco.

import type { Request, Response, NextFunction } from "express";
import { ZodError, z } from "zod";
import { calcularStatsTimes, compararRanking } from "../services/teamStatsService.js";

const rankingQuerySchema = z.object({
  desde:         z.preprocess((v) => (v === "" ? undefined : v), z.coerce.date().optional()),
  ate:           z.preprocess((v) => (v === "" ? undefined : v), z.coerce.date().optional()),
  tipo:          z.enum(["PONTOS_CORRIDOS", "MATA_MATA", "MISTO"]).optional(),
  campeonatoIds: z.preprocess(
    (v) => (typeof v === "string" ? v.split(",").map((x) => x.trim()).filter(Boolean) : v),
    z.array(z.string().uuid()).optional()
  ),
  temporada: z.string().optional(),
});

export async function rankingGlobal(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = rankingQuerySchema.parse(req.query);
    const userId = req.user!.id;

    const stats = await calcularStatsTimes({
      userId,
      desde:     parsed.desde,
      ate:       parsed.ate,
      tipo:      parsed.tipo,
      campeonatoIds: parsed.campeonatoIds,
      temporada: parsed.temporada,
    });

    const ordenados = [...stats].sort(compararRanking);

    const ranking = ordenados.map((s, i) => ({
      posicao:   i + 1,
      timeId:    s.timeId,
      timeNome:  s.timeNome,
      timeFoto:  s.timeFoto,
      jogos:     s.jogos,
      vitorias:  s.vitorias,
      empates:   s.empates,
      derrotas:  s.derrotas,
      golsPro:   s.golsPro,
      golsContra: s.golsContra,
      saldoGols: s.saldoGols,
      pontos:    s.pontos,
      campeonatos:    s.campeonatos,
      aproveitamento: s.aproveitamento,
    }));

    res.json({ sucesso: true, total: ranking.length, dados: ranking });
  } catch (err) {
    if (err instanceof ZodError) {
      const detalhes = err.issues.map((i) => ({ campo: i.path.join("."), mensagem: i.message }));
      res.status(400).json({ sucesso: false, erro: "Parâmetros inválidos", detalhes });
      return;
    }
    next(err);
  }
}
