  // src/controllers/timesController.ts
  // Controller de Times.
  //
  // Controllers são responsáveis por:
  //   1. Pegar dados validados da requisição
  //   2. Chamar a lógica de negócio (aqui simples, direto no Prisma)
  //   3. Retornar a resposta HTTP
  //
  // Erros não tratados aqui sobem para o errorHandler via next(err).

  import type { Request, Response, NextFunction } from "express";
  import prisma from "../lib/prisma.js";
  import type { CriarTimeInput } from "../types/schemas.js";
  import { calcularStatsTimes } from "../services/teamStatsService.js";
  import { eventBus } from "../services/eventBus.js";
  
  // ── POST /times ───────────────────────────────────────────────────────────
  export async function criarTime(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      // res.locals.body foi preenchido e validado pelo middleware validate()
      const { nome, foto } = res.locals.body as CriarTimeInput;
  
      const time = await prisma.time.create({
        data: {
          nome,
          // Se foto for string vazia, salva como null no banco
          foto: foto || null,
          userId: req.user!.id,
        },
      });

      // Notifica o próprio usuário (quem criou) via SSE
      if (req.user?.id) {
        eventBus.publish({
          type: "time.criado",
          userIds: [req.user.id],
          payload: { timeId: time.id },
        });
      }

      res.status(201).json({
        sucesso: true,
        dados: time,
        mensagem: "Time criado com sucesso",
      });
    } catch (err) {
      next(err); // Repassa para o errorHandler central
    }
  }
  
  // ── GET /times ────────────────────────────────────────────────────────────
  export async function listarTimes(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const times = await prisma.time.findMany({
        where: { userId: req.user!.id }, // isolamento tenant
        orderBy: { criadoEm: "desc" }, // Mais recentes primeiro
        include: {
          // Inclui em quais campeonatos cada time está inscrito
          campeonatos: {
            select: {
              campeonato: {
                select: { id: true, nome: true, tipo: true },
              },
            },
          },
        },
      });
  
      // Transforma o shape da relação pivot para algo mais limpo na resposta
      const timesFormatados = times.map((time) => ({
        ...time,
        campeonatos: time.campeonatos.map((ct) => ct.campeonato),
      }));
  
      res.status(200).json({
        sucesso: true,
        total: timesFormatados.length,
        dados: timesFormatados,
      });
    } catch (err) {
      next(err);
    }
  }
  
  // ── GET /times/:id ────────────────────────────────────────────────────────
  export async function buscarTime(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const id = req.params.id;
  if (!id || Array.isArray(id)) {
    res.status(400).json({
      sucesso: false,
      erro: "ID inválido",
    });
    return;
  }
      const time = await prisma.time.findUnique({
        where: { id },
        include: {
          campeonatos: {
            select: {
              campeonato: {
                select: { id: true, nome: true, tipo: true },
              },
            },
          },
        },
      });

      // 404 também se for de outro usuário — sem vazar existência
      if (!time || time.userId !== req.user!.id) {
        res.status(404).json({
          sucesso: false,
          erro: "Time não encontrado",
        });
        return;
      }

      res.status(200).json({
        sucesso: true,
        dados: {
          ...time,
          campeonatos: time.campeonatos.map((ct) => ct.campeonato),
        },
      });
    } catch (err) {
      next(err);
    }


  }

  // ── DELETE /times/:id ─────────────────────────────────────────
  export async function deletarTime(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { id } = req.params;
      if (!id || Array.isArray(id)) {
        res.status(400).json({ sucesso: false, erro: "ID inválido" });
        return;
      }

      const time = await prisma.time.findUnique({ where: { id } });
      if (!time || time.userId !== req.user!.id) {
        res.status(404).json({ sucesso: false, erro: "Time não encontrado" });
        return;
      }

      // Impede exclusão se o time está em campeonatos em andamento
      const emAndamento = await prisma.campeonatoTime.findFirst({
        where: {
          timeId: id,
          campeonato: { status: "EM_ANDAMENTO" },
        },
      });

      if (emAndamento) {
        res.status(409).json({
          sucesso: false,
          erro: "Não é possível excluir um time que está participando de um campeonato em andamento",
        });
        return;
      }

      await prisma.time.delete({ where: { id } });

      if (req.user?.id) {
        eventBus.publish({
          type: "time.removido",
          userIds: [req.user.id],
          payload: { timeId: id },
        });
      }

      res.status(200).json({
        sucesso: true,
        mensagem: "Time excluído com sucesso",
      });
    } catch (err) {
      next(err);
    }
  }

  // ── GET /times/:id/stats ──────────────────────────────────────
  // Estatísticas cumulativas do time escopadas às partidas do usuário.
  export async function buscarStatsTime(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const userId = req.user!.id;
      const { id } = req.params;
      if (!id || Array.isArray(id)) {
        res.status(400).json({ sucesso: false, erro: "ID inválido" });
        return;
      }

      const time = await prisma.time.findUnique({ where: { id } });
      if (!time || time.userId !== userId) {
        res.status(404).json({ sucesso: false, erro: "Time não encontrado" });
        return;
      }

      const { desde, ate, tipo, temporada } = req.query as Record<string, string | undefined>;
      const stats = await calcularStatsTimes({
        userId,
        timeIds: [id],
        desde: desde ? new Date(desde) : undefined,
        ate:   ate   ? new Date(ate)   : undefined,
        tipo:  tipo as any,
        temporada,
      });

      const s = stats[0]!;

      // Hidrata adversários das goleadas (uma única query extra)
      const adversariosIds = [s.maiorGoleadaAFavor?.adversarioId, s.maiorGoleadaSofrida?.adversarioId]
        .filter(Boolean) as string[];
      const adversariosMap = new Map<string, { id: string; nome: string; foto: string | null }>();
      if (adversariosIds.length > 0) {
        const adv = await prisma.time.findMany({
          where: { id: { in: adversariosIds } },
          select: { id: true, nome: true, foto: true },
        });
        for (const a of adv) adversariosMap.set(a.id, a);
      }

      // últimas 10 partidas concluídas (cronológicas desc)
      const ultimasPartidas = [...s.partidasOrdenadas]
        .sort((a, b) => {
          const da = a.dataRealizacao ? a.dataRealizacao.getTime() : 0;
          const db = b.dataRealizacao ? b.dataRealizacao.getTime() : 0;
          return db - da;
        })
        .slice(0, 10);

      // busca campeonatos disputados
      const participacoes = await prisma.campeonatoTime.count({
        where: {
          timeId: id,
          campeonato: { userId },
          ...(temporada ? { campeonato: { userId, temporada } } : {}),
        },
      });

      res.json({
        sucesso: true,
        dados: {
          time,
          jogos: s.jogos, vitorias: s.vitorias, empates: s.empates, derrotas: s.derrotas,
          golsPro: s.golsPro, golsContra: s.golsContra, saldoGols: s.saldoGols,
          pontos: s.pontos, aproveitamento: s.aproveitamento,
          titulos: s.titulos,
          campeonatosDisputados: participacoes,
          maiorSequenciaVitorias: s.maiorSequenciaVitorias,
          maiorGoleadaAFavor: s.maiorGoleadaAFavor
            ? { ...s.maiorGoleadaAFavor, adversario: adversariosMap.get(s.maiorGoleadaAFavor.adversarioId) ?? null }
            : null,
          maiorGoleadaSofrida: s.maiorGoleadaSofrida
            ? { ...s.maiorGoleadaSofrida, adversario: adversariosMap.get(s.maiorGoleadaSofrida.adversarioId) ?? null }
            : null,
          ultimasPartidas,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  export async function atualizarTime(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { id } = req.params;
      if (!id || Array.isArray(id)) {
    res.status(400).json({
      sucesso: false,
      erro: "ID inválido",
    });
    return;
  }
      const { nome, foto } = res.locals.body;

      const existe = await prisma.time.findUnique({
        where: { id },
      });

      if (!existe || existe.userId !== req.user!.id) {
        res.status(404).json({
          sucesso: false,
          erro: "Time não encontrado",
        });
        return;
      }

      const timeAtualizado = await prisma.time.update({
        where: { id },
        data: {
          nome,
          foto: foto || null,
        },
      });

      res.status(200).json({
        sucesso: true,
        dados: timeAtualizado,
        mensagem: "Time atualizado com sucesso",
      });
    } catch (err) {
      next(err);
    }
  }