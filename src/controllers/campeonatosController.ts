// src/controllers/campeonatosController.ts — v5 (multi-tenant)
 
import type { Request, Response, NextFunction } from "express";
import  prisma  from "../lib/prisma.js";
import type { CriarCampeonatoInput, GerarPartidasInput, AtualizarCampeonatoInput, ConvidarMembroInput } from "../types/schemas.js";
import { gerarPartidas } from "../services/geracaoPartidasService.js";
import { calcularClassificacao } from "../services/classificacaoService.js";
import { calcularShotsRanking } from "../services/resenhaService.js";
import { serializarCriterios } from "../services/campeonatoService.js";
import { CRITERIOS_PADRAO } from "../services/criteriosDesempate.js";
import {
  assertCampeonatoOwnership,
  assertPermissao,
  registrarOwner,
} from "../services/authorizationService.js";
import { eventBus } from "../services/eventBus.js";
import { BadRequestError, ForbiddenError } from "../lib/errors.js";

// Garante que TODOS os timeIds pertencem ao usuário — evita inscrever time alheio.
async function assertTimesPertencemAoUser(timeIds: string[], userId: string): Promise<void> {
  if (timeIds.length === 0) return;
  const validos = await prisma.time.count({ where: { id: { in: timeIds }, userId } });
  if (validos !== new Set(timeIds).size) {
    throw new BadRequestError("Algum dos times informados não existe ou não pertence a você", "INVALID_TIME_IDS");
  }
}
 
// ── POST /campeonatos ─────────────────────────────────────────
export async function criarCampeonato(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { nome, tipo, formatoMataMata, classificadosPorGrupo, timeIds, modoResenha } =
      res.locals.body as CriarCampeonatoInput;

    // Modo resenha (motor de odds) é uma feature de cargo BETA/ADMIN. Só pode ser
    // ligado na criação — depois é imutável (não há PATCH que altere o flag).
    if (modoResenha && req.user!.role !== "BETA" && req.user!.role !== "ADMIN") {
      throw new ForbiddenError(
        "Modo resenha disponível apenas para contas BETA",
        "MODO_RESENHA_FORBIDDEN"
      );
    }

    await assertTimesPertencemAoUser(timeIds, userId);

    // Cria campeonato + registra OWNER em uma transaction
    const campeonato = await prisma.$transaction(async (tx) => {
      const c = await tx.campeonato.create({
        data: {
          nome, tipo,
          formatoMataMata: formatoMataMata as any,
          classificadosPorGrupo,
          modoResenha,
          criteriosDesempate: serializarCriterios(CRITERIOS_PADRAO),
          userId,
          times: { create: timeIds.map((timeId) => ({ timeId })) },
        },
        include: { times: { include: { time: true } } },
      });
 
      // Registra o criador como OWNER na tabela de roles
      await tx.campeonatoUser.create({
        data: { userId, campeonatoId: c.id, role: "OWNER" },
      });
 
      return c;
    });
 
    res.status(201).json({
      sucesso: true,
      dados: campeonato,
      mensagem: "Campeonato criado. Use POST /campeonatos/:id/gerar-partidas para iniciar.",
    });
  } catch (err) { next(err); }
}
 
// ── GET /campeonatos ──────────────────────────────────────────
// Multi-tenant: filtra pelo userId do token — nunca vaza dados de outros
export async function listarCampeonatos(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { tipo, status, temporada } = req.query;

    const campeonatos = await prisma.campeonato.findMany({
      where: {
        userId,   // isolamento tenant
        ...(tipo      ? { tipo:      tipo      as any } : {}),
        ...(status    ? { status:    status    as any } : {}),
        ...(temporada ? { temporada: temporada as string } : {}),
      } as any,
      orderBy: { criadoEm: "desc" },
      include: {
        times:   { select: { time: { select: { id: true, nome: true, foto: true } } } },
        campeao: { select: { id: true, nome: true, foto: true } },
        _count:  { select: { partidas: true } },
      },
    });
 
    res.json({
      sucesso: true,
      total: campeonatos.length,
      dados: campeonatos.map((c) => ({
        ...c,
        totalTimes:   c.times.length,
        totalPartidas: c._count.partidas,
        times: c.times.map((ct) => ct.time),
      })),
    });
  } catch (err) { next(err); }
}
  type Params = {
  id: string;
};

type Query = {
  rodada?: string;
  status?: string;
  fase?: string;
  grupoId?: string;
  recalcular?: string;
};
type ParamsWithTimeId = {
  id: string;
  timeId: string;
};
// ── GET /campeonatos/:id ──────────────────────────────────────
export async function buscarCampeonato(req: Request<Params, any, any, Query>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // assertCampeonatoOwnership lança 404 se não existir ou não pertencer
    await assertCampeonatoOwnership(req.params.id!, req.user!.id);
 
    const campeonato = await prisma.campeonato.findUnique({
      where: { id: req.params.id },
      include: { times: { include: { time: true } }, grupos: true, campeao: true },
    });
 
    res.json({ sucesso: true, dados: campeonato });
  } catch (err) { next(err); }
}
 
// ── POST /campeonatos/:id/gerar-partidas ──────────────────────
export async function gerarPartidasCampeonato(req: Request<Params, any, any, Query>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPermissao(req.params.id!, req.user!.id, ["OWNER", "ADMIN"]);
    await gerarPartidas(req.params.id!, (res.locals.body ?? {}) as GerarPartidasInput);
    res.json({ sucesso: true, mensagem: "Partidas geradas. Campeonato em andamento!" });
  } catch (err) { next(err); }
}
 
// ── GET /campeonatos/:id/tabela ───────────────────────────────
export async function buscarTabela(req: Request<Params, any, any, Query>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPermissao(req.params.id!, req.user!.id, ["OWNER", "ADMIN", "VIEWER"]);
 
    const campeonato = await prisma.campeonato.findUnique({
      where: { id: req.params.id },
      select: { tipo: true },
    });
    if (campeonato?.tipo === "MATA_MATA") {
      res.status(400).json({ sucesso: false, erro: "Mata-mata não possui tabela. Use /chaveamento." });
      return;
    }
 
    const { grupoId, recalcular } = req.query;
    const classificacao = await calcularClassificacao(
      req.params.id!,
      grupoId as string | undefined,
      undefined,
      recalcular === "true"
    );
 
    res.json({ sucesso: true, dados: classificacao });
  } catch (err) { next(err); }
}
 
// ── GET /campeonatos/:id/resenha/shots ────────────────────────
// Ranking de shots do modo resenha: fatos crus por time somando TODAS as
// partidas concluídas (grupos E mata-mata). Funciona para qualquer tipo,
// inclusive MATA_MATA puro — diferente da tabela.
export async function buscarShotsResenha(req: Request<Params, any, any, Query>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPermissao(req.params.id!, req.user!.id, ["OWNER", "ADMIN", "VIEWER"]);

    const dados = await calcularShotsRanking(req.params.id!);

    res.json({ sucesso: true, dados });
  } catch (err) { next(err); }
}

// ── GET /campeonatos/:id/chaveamento (/bracket) ───────────────
export async function buscarChaveamento(req: Request<Params, any, any, Query>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPermissao(req.params.id!, req.user!.id, ["OWNER", "ADMIN", "VIEWER"]);
 
    const partidas = await prisma.partida.findMany({
      where: { campeonatoId: req.params.id!, faseMataMata: { not: null } },
      orderBy: [{ faseMataMata: "asc" }, { criadoEm: "asc" }],
    });
 
    const timeIds  = [...new Set(partidas.flatMap((p) => [p.timeCasaId, p.timeForaId]))];
    const timesMap = Object.fromEntries(
      (await prisma.time.findMany({ where: { id: { in: timeIds } }, select: { id: true, nome: true, foto: true } }))
        .map((t) => [t.id, t])
    );
 
    const fases: Record<string, typeof partidas> = {};
    for (const p of partidas) {
      const fase = p.faseMataMata!;
      if (!fases[fase]) fases[fase] = [];
      fases[fase]!.push(p);
    }
 
    res.json({
      sucesso: true,
      dados: Object.entries(fases).map(([fase, jogos]) => ({
        fase,
        jogos: jogos.map((j) => ({
          id: j.id, status: j.status, jogo: j.jogo,
          golsCasa: j.golsCasa, golsFora: j.golsFora,
          timeCasa: timesMap[j.timeCasaId],
          timeFora: timesMap[j.timeForaId],
        })),
      })),
    });
  } catch (err) { next(err); }
}
 
// ── GET /campeonatos/:id/historico ────────────────────────────
export async function buscarHistorico(req: Request<Params, any, any, Query>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPermissao(req.params.id!, req.user!.id, ["OWNER", "ADMIN", "VIEWER"]);
 
    const campeonato = await prisma.campeonato.findUnique({
      where: { id: req.params.id!, status: "FINALIZADO" },
      include: { campeao: true, times: { include: { time: true } } },
    });
    if (!campeonato) { res.status(404).json({ sucesso: false, erro: "Campeonato finalizado não encontrado" }); return; }
 
    const partidas = await prisma.partida.findMany({ where: { campeonatoId: campeonato.id, status: "CONCLUIDA" } });
    const totalGols = partidas.reduce((acc, p) => acc + (p.golsCasa ?? 0) + (p.golsFora ?? 0), 0);
 
    res.json({
      sucesso: true,
      dados: {
        campeonato: { id: campeonato.id, nome: campeonato.nome, tipo: campeonato.tipo },
        campeao: campeonato.campeao,
        estatisticasGerais: {
          totalPartidas: partidas.length,
          totalGols,
          mediaPorPartida: partidas.length > 0 ? +(totalGols / partidas.length).toFixed(2) : 0,
        },
        classificacaoFinal: campeonato.tipo !== "MATA_MATA"
          ? await calcularClassificacao(campeonato.id)
          : null,
      },
    });
  } catch (err) { next(err); }
}
 
// ── POST /campeonatos/:id/times ───────────────────────────────
export async function inscreverTimes(req: Request<Params, any, any, Query>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPermissao(req.params.id!, req.user!.id, ["OWNER", "ADMIN"]);
    const { timeIds } = res.locals.body as { timeIds: string[] };

    // ADMIN só pode inscrever os próprios times — sem expor times alheios
    await assertTimesPertencemAoUser(timeIds, req.user!.id);

    const campeonato = await prisma.campeonato.findUnique({ where: { id: req.params.id }, select: { status: true } });
    if (campeonato?.status !== "RASCUNHO") {
      res.status(400).json({ sucesso: false, erro: "Só é possível inscrever times no status RASCUNHO" }); return;
    }
 
    await prisma.campeonatoTime.createMany({
      data: timeIds.map((timeId) => ({ campeonatoId: req.params.id!, timeId })),
      skipDuplicates: true,
    });
    res.json({ sucesso: true, mensagem: `${timeIds.length} time(s) inscrito(s)` });
  } catch (err) { next(err); }
}
 
// ── DELETE /campeonatos/:id/times/:timeId ─────────────────────
export async function removerTime(req: Request<ParamsWithTimeId, any, any, Query>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPermissao(req.params.id!, req.user!.id, ["OWNER", "ADMIN"]);
    await prisma.campeonatoTime.delete({
      where: { campeonatoId_timeId: { campeonatoId: req.params.id!, timeId: req.params.timeId! } },
    });
    res.json({ sucesso: true, mensagem: "Time removido do campeonato" });
  } catch (err) { next(err); }
}
 
// ── PATCH /campeonatos/:id ────────────────────────────────────
// Aceita { nome?, temporada? } — permite mover campeonato entre temporadas.
export async function atualizarCampeonato(
  req: Request<Params, any, any, Query>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPermissao(req.params.id!, req.user!.id, ["OWNER", "ADMIN"]);
    const body = res.locals.body as AtualizarCampeonatoInput;

    const atualizado = await prisma.campeonato.update({
      where: { id: req.params.id! },
      data: {
        ...(body.nome      !== undefined ? { nome:      body.nome }      : {}),
        ...(body.temporada !== undefined ? { temporada: body.temporada } : {}),
      } as any,
    });

    // Notifica todos os membros do campeonato via SSE
    const membros = await prisma.campeonatoUser.findMany({
      where: { campeonatoId: atualizado.id },
      select: { userId: true },
    });
    const userIds = [...new Set(membros.map((m) => m.userId))];
    if (userIds.length > 0) {
      eventBus.publish({
        type: "campeonato.atualizado",
        userIds,
        payload: { campeonatoId: atualizado.id },
      });
    }

    res.json({ sucesso: true, dados: atualizado, mensagem: "Campeonato atualizado" });
  } catch (err) { next(err); }
}

// ── POST /campeonatos/:id/membros ─────────────────────────────
// Convida outro usuário (por email) com uma role específica
export async function convidarMembro(req: Request<Params, any, any, Query>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertPermissao(req.params.id!, req.user!.id, ["OWNER"]);
    const { email, role } = res.locals.body as ConvidarMembroInput;

    const convidado = await prisma.user.findUnique({ where: { email } });

    // Resposta uniforme — não revela se existe conta com esse email (evita user
    // enumeration). O convite só surte efeito quando há uma conta correspondente.
    if (convidado) {
      await prisma.campeonatoUser.upsert({
        where: { userId_campeonatoId: { userId: convidado.id, campeonatoId: req.params.id! } },
        create: { userId: convidado.id, campeonatoId: req.params.id!, role },
        update: { role },
      });
    }

    res.json({
      sucesso: true,
      mensagem: `Se houver uma conta com ${email}, o acesso como ${role} foi concedido.`,
    });
  } catch (err) { next(err); }
}