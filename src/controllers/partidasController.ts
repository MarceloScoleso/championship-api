// src/controllers/partidasController.ts — v6 (paginação + filtros + cross-campeonato)

import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import  prisma  from "../lib/prisma.js";
import type { RegistrarResultadoInput } from "../types/schemas.js";
import { listarPartidasQuerySchema } from "../types/schemas.js";
import { Prisma } from "@prisma/client";
import * as partidaService from "../services/partidaService.js";
import { assertPartidaAcesso } from "../services/authorizationService.js";
 type Params = {
  id: string;
};

// ── Helpers ──────────────────────────────────────────────────
function respondeQueryInvalida(res: Response, err: ZodError): void {
  const detalhes = err.issues.map((i) => ({ campo: i.path.join("."), mensagem: i.message }));
  res.status(400).json({
    sucesso: false,
    erro: "Parâmetros de consulta inválidos",
    detalhes,
  });
}

function montarOrderBy(sort: string, order: "asc" | "desc"): Prisma.PartidaOrderByWithRelationInput[] {
  if (sort === "dataRealizacao") {
    // Null fica no fim quando asc, no topo quando desc — desempate por rodada/criadoEm p/ determinismo
    return [
      { dataRealizacao: { sort: order, nulls: order === "asc" ? "last" : "first" } as any },
      { rodada: order },
      { criadoEm: order },
    ];
  }
  if (sort === "rodada") {
    return [{ rodada: order }, { faseMataMata: "asc" }, { criadoEm: order }];
  }
  return [{ criadoEm: order }, { rodada: "asc" }];
}

function montarWhere(
  parsed: ReturnType<typeof listarPartidasQuerySchema.parse>,
  campeonatoIdsPermitidos: string[],
  campeonatoIdParam?: string
): Prisma.PartidaWhereInput {
  const filtros: Prisma.PartidaWhereInput = {};

  if (campeonatoIdParam) {
    filtros.campeonatoId = campeonatoIdParam;
  } else {
    const ids = parsed.campeonatoIds && parsed.campeonatoIds.length > 0
      ? parsed.campeonatoIds.filter((id) => campeonatoIdsPermitidos.includes(id))
      : campeonatoIdsPermitidos;
    filtros.campeonatoId = { in: ids };
  }

  if (parsed.rodada)  filtros.rodada       = parsed.rodada;
  if (parsed.status)  filtros.status       = parsed.status;
  if (parsed.fase)    filtros.faseMataMata = parsed.fase;
  if (parsed.grupoId) filtros.grupoId      = parsed.grupoId;

  if (parsed.since || parsed.until) {
    filtros.dataRealizacao = {
      ...(parsed.since ? { gte: parsed.since } : {}),
      ...(parsed.until ? { lte: parsed.until } : {}),
    };
  }

  return filtros;
}

// ── GET /campeonatos/:id/partidas ─────────────────────────────
export async function listarPartidas(
  req: Request<Params>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id: campeonatoId } = req.params;
    const parsed = listarPartidasQuerySchema.parse(req.query);
    const limit  = parsed.limit  ?? 50;
    const offset = parsed.offset ?? 0;

    const where = montarWhere(parsed, [campeonatoId!], campeonatoId);
    const orderBy = montarOrderBy(parsed.sort!, parsed.order!);

    const [total, partidas] = await Promise.all([
      prisma.partida.count({ where }),
      prisma.partida.findMany({
        where,
        include: { estatisticaCasa: true, estatisticaFora: true },
        orderBy,
        skip: offset,
        take: limit,
      }),
    ]);

    const timeIds  = [...new Set(partidas.flatMap((p) => [p.timeCasaId, p.timeForaId]))];
    const timesMap = Object.fromEntries(
      (await prisma.time.findMany({
        where: { id: { in: timeIds } },
        select: { id: true, nome: true, foto: true },
      })).map((t) => [t.id, t])
    );

    res.json({
      sucesso: true,
      total,
      limit,
      offset,
      dados: partidas.map((p) => ({
        ...p,
        timeCasa: timesMap[p.timeCasaId],
        timeFora: timesMap[p.timeForaId],
      })),
    });
  } catch (err) {
    if (err instanceof ZodError) { respondeQueryInvalida(res, err); return; }
    next(err);
  }
}

// ── GET /partidas (cross-campeonato) ──────────────────────────
// Retorna partidas de todos os campeonatos do usuário autenticado (isolamento tenant).
export async function listarPartidasDoUsuario(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const parsed = listarPartidasQuerySchema.parse(req.query);
    const limit  = parsed.limit  ?? 50;
    const offset = parsed.offset ?? 0;

    // Só campeonatos do usuário — uma ida ao banco para descobrir os IDs
    const meusCampeonatos = await prisma.campeonato.findMany({
      where: {
        userId,
        ...(parsed.temporada ? { temporada: parsed.temporada } : {}),
      } as any,
      select: { id: true },
    });
    const ids = meusCampeonatos.map((c) => c.id);

    if (ids.length === 0) {
      res.json({ sucesso: true, total: 0, limit, offset, dados: [] });
      return;
    }

    const where = montarWhere(parsed, ids);
    const orderBy = montarOrderBy(parsed.sort!, parsed.order!);

    const [total, partidas] = await Promise.all([
      prisma.partida.count({ where }),
      prisma.partida.findMany({
        where,
        include: { estatisticaCasa: true, estatisticaFora: true },
        orderBy,
        skip: offset,
        take: limit,
      }),
    ]);

    const timeIds  = [...new Set(partidas.flatMap((p) => [p.timeCasaId, p.timeForaId]))];
    const timesMap = Object.fromEntries(
      (await prisma.time.findMany({
        where: { id: { in: timeIds } },
        select: { id: true, nome: true, foto: true },
      })).map((t) => [t.id, t])
    );

    res.json({
      sucesso: true,
      total,
      limit,
      offset,
      dados: partidas.map((p) => ({
        ...p,
        timeCasa: timesMap[p.timeCasaId],
        timeFora: timesMap[p.timeForaId],
      })),
    });
  } catch (err) {
    if (err instanceof ZodError) { respondeQueryInvalida(res, err); return; }
    next(err);
  }
}
 
// ── GET /partidas/:id ─────────────────────────────────────────
export async function buscarPartida(req: Request<Params>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Viewer pode ver — qualquer role
    await assertPartidaAcesso(req.params.id!, req.user!.id, ["OWNER", "ADMIN", "VIEWER"]);
 
    const partida = await prisma.partida.findUnique({
      where: { id: req.params.id },
      include: { estatisticaCasa: true, estatisticaFora: true },
    });
 
    const [timeCasa, timeFora] = await Promise.all([
      prisma.time.findUnique({ where: { id: partida!.timeCasaId } }),
      prisma.time.findUnique({ where: { id: partida!.timeForaId } }),
    ]);
 
    res.json({ sucesso: true, dados: { ...partida, timeCasa, timeFora } });
  } catch (err) { next(err); }
}
 
// ── POST /partidas/:id/resultado ──────────────────────────────
export async function registrarResultado(req: Request<Params>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Apenas OWNER e ADMIN podem registrar resultado
    await assertPartidaAcesso(req.params.id!, req.user!.id, ["OWNER", "ADMIN"]);
    await partidaService.registrarResultado(req.params.id!, res.locals.body as RegistrarResultadoInput);
 
    const atualizada = await prisma.partida.findUnique({
      where: { id: req.params.id },
      include: { estatisticaCasa: true, estatisticaFora: true },
    });
    res.json({ sucesso: true, dados: atualizada, mensagem: "Resultado registrado com sucesso" });
  } catch (err) { next(err); }
}
 
// ── DELETE /partidas/:id/resultado ────────────────────────────
export async function removerResultado(req: Request<Params>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPartidaAcesso(req.params.id!, req.user!.id, ["OWNER", "ADMIN"]);
    await partidaService.removerResultado(req.params.id!);
    res.json({ sucesso: true, mensagem: "Resultado removido — partida voltou para PENDENTE" });
  } catch (err) { next(err); }
}
 
// ── GET /partidas/:id/logs ────────────────────────────────────
export async function listarLogs(req: Request<Params>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPartidaAcesso(req.params.id!, req.user!.id, ["OWNER", "ADMIN", "VIEWER"]);
    const logs = await partidaService.buscarLogsPartida(req.params.id!);
    res.json({ sucesso: true, total: logs.length, dados: logs });
  } catch (err) { next(err); }
}