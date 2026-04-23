// src/controllers/temporadasController.ts
// GET /temporadas — lista distinct de temporadas do usuário com contagens.

import type { Request, Response, NextFunction } from "express";
import prisma from "../lib/prisma.js";

export async function listarTemporadas(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;

    // Usa select. O campo "temporada" foi adicionado via migration.
    // Evitamos groupBy por interação com o tipo gerado do Prisma —
    // a contagem em memória é O(N) no nº de campeonatos do usuário.
    const campeonatos = (await prisma.campeonato.findMany({
      where: { userId },
      select: { temporada: true } as any,
    })) as unknown as Array<{ temporada: string | null }>;

    const contagem = new Map<string, number>();
    for (const c of campeonatos) {
      if (!c.temporada) continue;
      contagem.set(c.temporada, (contagem.get(c.temporada) ?? 0) + 1);
    }

    const dados = [...contagem.entries()]
      .map(([temporada, totalCampeonatos]) => ({ temporada, totalCampeonatos }))
      .sort((a, b) => b.temporada.localeCompare(a.temporada));

    res.json({ sucesso: true, total: dados.length, dados });
  } catch (err) {
    next(err);
  }
}
