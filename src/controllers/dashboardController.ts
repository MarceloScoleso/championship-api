// src/controllers/dashboardController.ts
// GET /dashboard — endpoint agregado para a Home.
// Objetivo: substituir as ~2N+1 chamadas da Home por 1 única chamada.
// Estratégia: uma query por coleção, hidratação de times em lote.

import type { Request, Response, NextFunction } from "express";
import { ZodError, z } from "zod";
import prisma from "../lib/prisma.js";
import { calcularClassificacao } from "../services/classificacaoService.js";

const dashboardQuerySchema = z.object({
  limitRecent:   z.preprocess((v) => (v === undefined || v === "" ? 5 : Number(v)), z.number().int().min(0).max(50)),
  limitUpcoming: z.preprocess((v) => (v === undefined || v === "" ? 5 : Number(v)), z.number().int().min(0).max(50)),
  topN:          z.preprocess((v) => (v === undefined || v === "" ? 5 : Number(v)), z.number().int().min(1).max(30)),
  temporada:     z.string().optional(),
});

export async function getDashboard(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { limitRecent, limitUpcoming, topN, temporada } = dashboardQuerySchema.parse(req.query);

    // 1. campeonatos do usuário
    const campeonatos = await prisma.campeonato.findMany({
      where: {
        userId,
        ...(temporada ? { temporada } : {}),
      } as any,
      orderBy: { criadoEm: "desc" },
      include: {
        times:   { select: { time: { select: { id: true, nome: true, foto: true } } } },
        campeao: { select: { id: true, nome: true, foto: true } },
        _count:  { select: { partidas: true } },
      },
    });
    const campeonatosIds = campeonatos.map((c) => c.id);

    if (campeonatosIds.length === 0) {
      // time ids mesmo assim — usuário pode ter criado times antes de criar campeonatos
      const times = await prisma.time.findMany({ where: { userId }, orderBy: { criadoEm: "desc" } });
      res.set("Cache-Control", "private, max-age=15");
      res.json({
        sucesso: true,
        dados: {
          campeonatos: [],
          times,
          resumo: {
            emAndamento: 0, finalizados: 0, rascunhos: 0,
            totalTimes: times.length, totalPartidas: 0, totalConcluidas: 0,
          },
          ultimasPartidas: [],
          proximasPartidas: [],
          classificacoes: [],
        },
      });
      return;
    }

    // 2. paraleliza queries independentes
    const [ultimasRaw, proximasRaw, totalConcluidas, times, todosOsTimeIdsUsados, statsPorCampeonato] = await Promise.all([
      prisma.partida.findMany({
        where: { campeonatoId: { in: campeonatosIds }, status: "CONCLUIDA" },
        orderBy: [{ dataRealizacao: "desc" }, { atualizadoEm: "desc" }],
        take: limitRecent,
      }),
      prisma.partida.findMany({
        where: { campeonatoId: { in: campeonatosIds }, status: "PENDENTE" },
        orderBy: [
          { dataPrevista: { sort: "asc", nulls: "last" } as any },
          { rodada: "asc" },
          { criadoEm: "asc" },
        ],
        take: limitUpcoming,
      }),
      prisma.partida.count({
        where: { campeonatoId: { in: campeonatosIds }, status: "CONCLUIDA" },
      }),
      prisma.time.findMany({ where: { userId }, orderBy: { criadoEm: "desc" } }),
      prisma.campeonatoTime.findMany({
        where: { campeonatoId: { in: campeonatosIds } },
        select: { timeId: true },
      }),
      // Agregados por campeonato — usados por /dashboard (Histórico no front):
      // partidasConcluidas e ultimaPartidaEm.  Custo: 1 query independente
      // do nº de campeonatos (evita N+1 no cliente).
      prisma.partida.groupBy({
        by: ["campeonatoId"],
        where: { campeonatoId: { in: campeonatosIds }, status: "CONCLUIDA" },
        _count: { _all: true },
        _max:   { dataRealizacao: true },
      }),
    ]);

    // indexa os agregados por campeonatoId para merge em O(1)
    const statsCampMap = new Map<string, { partidasConcluidas: number; ultimaPartidaEm: string | null }>();
    for (const s of statsPorCampeonato) {
      statsCampMap.set(s.campeonatoId, {
        partidasConcluidas: s._count._all,
        ultimaPartidaEm:    s._max.dataRealizacao ? s._max.dataRealizacao.toISOString() : null,
      });
    }

    // hidrata times das partidas em uma única ida ao banco
    const timeIdsPartidas = [...new Set(
      [...ultimasRaw, ...proximasRaw].flatMap((p) => [p.timeCasaId, p.timeForaId])
    )];
    const timesPartidasMap = Object.fromEntries(
      (await prisma.time.findMany({
        where: { id: { in: timeIdsPartidas } },
        select: { id: true, nome: true, foto: true },
      })).map((t) => [t.id, t])
    );

    const hidratar = (p: typeof ultimasRaw[number]) => ({
      ...p,
      timeCasa: timesPartidasMap[p.timeCasaId],
      timeFora: timesPartidasMap[p.timeForaId],
    });

    // 3. resumo
    const resumo = {
      emAndamento:  campeonatos.filter((c) => c.status === "EM_ANDAMENTO").length,
      finalizados:  campeonatos.filter((c) => c.status === "FINALIZADO").length,
      rascunhos:    campeonatos.filter((c) => c.status === "RASCUNHO").length,
      totalTimes:   new Set(todosOsTimeIdsUsados.map((ct) => ct.timeId)).size || times.length,
      totalPartidas: campeonatos.reduce((acc, c) => acc + c._count.partidas, 0),
      totalConcluidas,
    };

    // 4. classificações (só EM_ANDAMENTO + não-MATA_MATA) — topN linhas
    const emAndamento = campeonatos.filter(
      (c) => c.status === "EM_ANDAMENTO" && c.tipo !== "MATA_MATA"
    );
    const classificacoes = await Promise.all(
      emAndamento.map(async (c) => {
        const tabela = await calcularClassificacao(c.id);
        return {
          campeonatoId:   c.id,
          campeonatoNome: c.nome,
          tabela: tabela.slice(0, topN),
        };
      })
    );

    res.set("Cache-Control", "private, max-age=15");
    res.json({
      sucesso: true,
      dados: {
        campeonatos: campeonatos.map((c) => {
          const agg = statsCampMap.get(c.id);
          return {
            ...c,
            totalTimes: c.times.length,
            totalPartidas: c._count.partidas,
            times: c.times.map((ct) => ct.time),
            partidasConcluidas: agg?.partidasConcluidas ?? 0,
            ultimaPartidaEm:    agg?.ultimaPartidaEm    ?? null,
          };
        }),
        times,
        resumo,
        ultimasPartidas:  ultimasRaw.map(hidratar),
        proximasPartidas: proximasRaw.map(hidratar),
        classificacoes,
      },
    });
  } catch (err) {
    if (err instanceof ZodError) {
      const detalhes = err.issues.map((i) => ({ campo: i.path.join("."), mensagem: i.message }));
      res.status(400).json({ sucesso: false, erro: "Parâmetros inválidos", detalhes });
      return;
    }
    next(err);
  }
}
