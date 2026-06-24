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
  import { colocacoesFinais } from "../services/classificacaoService.js";
  import { obterDescricaoIA } from "../services/teamDescriptionService.js";
  import { obterDescricaoConfronto } from "../services/confrontoDescriptionService.js";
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

  // ── GET /times/:id/historico ──────────────────────────────────
  // Histórico/carreira do time agregado entre TODOS os campeonatos do usuário,
  // com recordes, breakdown por campeonato e descrição "engraçada" por IA (cacheada).
  export async function buscarHistoricoTime(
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

      // 1. Base: stats agregados globais (V/E/D, gols, títulos, goleadas, partidas).
      const stats = await calcularStatsTimes({ userId, timeIds: [id] });
      const s = stats[0]!;

      // 2. Uma única passada pelas partidas cronológicas para derivar:
      //    - métricas novas (maiorSeqInvicto, jogosSemSofrer);
      //    - stats por campeonato (jogos/V/E/D/gols dentro de cada um).
      interface CampStat {
        jogos: number; vitorias: number; empates: number; derrotas: number;
        golsPro: number; golsContra: number;
      }
      const statPorCampeonato = new Map<string, CampStat>();
      const partidaParaCampeonato = new Map<string, string>();
      let maiorSeqInvicto = 0, seqInvictoAtual = 0, jogosSemSofrer = 0;

      for (const p of s.partidasOrdenadas) {
        const ehCasa = p.timeCasaId === id;
        const meus  = ehCasa ? (p.golsCasa ?? 0) : (p.golsFora ?? 0);
        const deles = ehCasa ? (p.golsFora ?? 0) : (p.golsCasa ?? 0);

        partidaParaCampeonato.set(p.id, p.campeonatoId);

        if (deles === 0) jogosSemSofrer++;
        if (meus >= deles) { // vitória ou empate = sem derrota
          seqInvictoAtual++;
          if (seqInvictoAtual > maiorSeqInvicto) maiorSeqInvicto = seqInvictoAtual;
        } else {
          seqInvictoAtual = 0;
        }

        let cs = statPorCampeonato.get(p.campeonatoId);
        if (!cs) {
          cs = { jogos: 0, vitorias: 0, empates: 0, derrotas: 0, golsPro: 0, golsContra: 0 };
          statPorCampeonato.set(p.campeonatoId, cs);
        }
        cs.jogos++;
        cs.golsPro    += meus;
        cs.golsContra += deles;
        if      (meus > deles)  cs.vitorias++;
        else if (meus === deles) cs.empates++;
        else                     cs.derrotas++;
      }

      // 3. Campeonatos disputados (mais recente → mais antigo).
      const participacoes = await prisma.campeonatoTime.findMany({
        where: { timeId: id, campeonato: { userId } },
        select: {
          campeonato: {
            select: { id: true, nome: true, tipo: true, status: true, campeaoId: true, criadoEm: true },
          },
        },
        orderBy: { campeonato: { criadoEm: "desc" } },
      });

      const ZERO: CampStat = { jogos: 0, vitorias: 0, empates: 0, derrotas: 0, golsPro: 0, golsContra: 0 };
      const campNomeMap = new Map<string, string>();
      let vices = 0;

      const campeonatos = [];
      for (const part of participacoes) {
        const c = part.campeonato;
        campNomeMap.set(c.id, c.nome);
        const cs = statPorCampeonato.get(c.id) ?? ZERO;
        const campeao = c.campeaoId === id;

        // Colocação final do time nos três formatos (PONTOS_CORRIDOS, MATA_MATA,
        // MISTO). Campeão=1, vice=2, 3º/4º com disputa de 3º lugar, faixas 5/9
        // para quartas/oitavas. Mata-mata/grupos resolvidos por colocacoesFinais.
        let posicao: number | null = null;
        let totalTimes = 0;
        try {
          const colocacoes = await colocacoesFinais(c.id);
          totalTimes = colocacoes.totalTimes;
          posicao = colocacoes.posicoes.get(id) ?? null;
        } catch {
          posicao = null;
        }
        if (totalTimes === 0) {
          totalTimes = await prisma.campeonatoTime.count({ where: { campeonatoId: c.id } });
        }

        if (c.status === "FINALIZADO" && posicao === 2) vices++;

        campeonatos.push({
          id: c.id, nome: c.nome, tipo: c.tipo, status: c.status,
          posicao, totalTimes, campeao,
          jogos: cs.jogos, vitorias: cs.vitorias, empates: cs.empates, derrotas: cs.derrotas,
          golsPro: cs.golsPro, golsContra: cs.golsContra,
        });
      }

      // 4. Recordes: hidrata adversário (nome/foto) e nome do campeonato das goleadas.
      const adversariosIds = [s.maiorGoleadaAFavor?.adversarioId, s.maiorGoleadaSofrida?.adversarioId]
        .filter(Boolean) as string[];
      const adversariosMap = new Map<string, { nome: string; foto: string | null }>();
      if (adversariosIds.length > 0) {
        const adv = await prisma.time.findMany({
          where: { id: { in: adversariosIds } },
          select: { id: true, nome: true, foto: true },
        });
        for (const a of adv) adversariosMap.set(a.id, { nome: a.nome, foto: a.foto });
      }

      const montarRecorde = (g: typeof s.maiorGoleadaAFavor) => {
        if (!g) return null;
        const adv = adversariosMap.get(g.adversarioId);
        const campId = partidaParaCampeonato.get(g.partidaId);
        return {
          golsPro: g.golsPro,
          golsContra: g.golsContra,
          adversarioNome: adv?.nome ?? "Desconhecido",
          adversarioFoto: adv?.foto ?? null,
          campeonatoNome: campId ? (campNomeMap.get(campId) ?? "") : "",
        };
      };

      // 5. Descrição por IA (cacheada; fallback nulo se sem chave/erro).
      const descricao = await obterDescricaoIA(time, {
        nome: time.nome,
        jogos: s.jogos, vitorias: s.vitorias, empates: s.empates, derrotas: s.derrotas,
        golsPro: s.golsPro, golsContra: s.golsContra,
        titulos: s.titulos, vices,
        maiorSeqVitorias: s.maiorSequenciaVitorias,
        maiorSeqInvicto, jogosSemSofrer,
      });

      res.json({
        sucesso: true,
        dados: {
          time: { id: time.id, nome: time.nome, foto: time.foto },
          stats: {
            jogos: s.jogos, vitorias: s.vitorias, empates: s.empates, derrotas: s.derrotas,
            golsPro: s.golsPro, golsContra: s.golsContra, saldoGols: s.saldoGols,
            pontos: s.pontos, aproveitamento: s.aproveitamento,
            campeonatos: s.campeonatos,
            titulos: s.titulos, vices,
          },
          campeonatos,
          recordes: {
            maiorGoleada: montarRecorde(s.maiorGoleadaAFavor),
            piorDerrota:  montarRecorde(s.maiorGoleadaSofrida),
            maiorSeqVitorias: s.maiorSequenciaVitorias,
            maiorSeqInvicto,
            jogosSemSofrer,
          },
          descricao,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  // ── GET /times/:id/confrontos ─────────────────────────────────
  // Retrospecto do time contra cada adversário (head-to-head), escopado às
  // partidas CONCLUIDA dos campeonatos do usuário. Ordenado por nº de jogos desc.
  export async function buscarConfrontos(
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

      const partidas = await prisma.partida.findMany({
        where: {
          status: "CONCLUIDA",
          campeonato: { userId },
          OR: [{ timeCasaId: id }, { timeForaId: id }],
        },
        select: {
          timeCasaId: true, timeForaId: true,
          golsCasa: true, golsFora: true, vencedorId: true,
        },
      });

      interface Acc {
        jogos: number; vitorias: number; empates: number; derrotas: number;
        golsPro: number; golsContra: number;
      }
      const porAdversario = new Map<string, Acc>();
      for (const p of partidas) {
        const ehCasa = p.timeCasaId === id;
        const adversarioId = ehCasa ? p.timeForaId : p.timeCasaId;
        const meus  = ehCasa ? (p.golsCasa ?? 0) : (p.golsFora ?? 0);
        const deles = ehCasa ? (p.golsFora ?? 0) : (p.golsCasa ?? 0);

        let a = porAdversario.get(adversarioId);
        if (!a) {
          a = { jogos: 0, vitorias: 0, empates: 0, derrotas: 0, golsPro: 0, golsContra: 0 };
          porAdversario.set(adversarioId, a);
        }
        a.jogos++;
        a.golsPro    += meus;
        a.golsContra += deles;

        if (p.vencedorId) {
          if (p.vencedorId === id) a.vitorias++;
          else                     a.derrotas++;
        } else if (meus > deles)   a.vitorias++;
        else if (meus === deles)   a.empates++;
        else                       a.derrotas++;
      }

      // Hidrata nome/foto dos adversários.
      const adversariosMap = new Map<string, { id: string; nome: string; foto: string | null }>();
      if (porAdversario.size > 0) {
        const advs = await prisma.time.findMany({
          where: { id: { in: [...porAdversario.keys()] } },
          select: { id: true, nome: true, foto: true },
        });
        for (const adv of advs) adversariosMap.set(adv.id, adv);
      }

      const dados = [...porAdversario.entries()]
        .map(([advId, a]) => {
          const adv = adversariosMap.get(advId);
          return {
            adversario: { id: advId, nome: adv?.nome ?? "Desconhecido", foto: adv?.foto ?? null },
            jogos: a.jogos, vitorias: a.vitorias, empates: a.empates, derrotas: a.derrotas,
            golsPro: a.golsPro, golsContra: a.golsContra,
          };
        })
        // Clássicos (mais jogos) no topo; desempate por nome para determinismo.
        .sort((x, y) => (y.jogos - x.jogos) || x.adversario.nome.localeCompare(y.adversario.nome));

      res.json({ sucesso: true, total: dados.length, dados });
    } catch (err) {
      next(err);
    }
  }

  // ── GET /times/:id/confronto/:adversarioId ────────────────────
  // Detalhe do confronto direto entre :id e :adversarioId (só jogos onde os dois
  // lados são exatamente esses dois times), com lista de partidas e descrição IA.
  export async function buscarConfrontoDetalhe(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const userId = req.user!.id;
      const { id, adversarioId } = req.params;
      if (!id || Array.isArray(id) || !adversarioId || Array.isArray(adversarioId)) {
        res.status(400).json({ sucesso: false, erro: "ID inválido" });
        return;
      }

      // Ambos os times precisam existir e pertencer ao usuário (isolamento tenant).
      const [time, adversario] = await Promise.all([
        prisma.time.findUnique({ where: { id } }),
        prisma.time.findUnique({ where: { id: adversarioId } }),
      ]);
      if (!time || time.userId !== userId) {
        res.status(404).json({ sucesso: false, erro: "Time não encontrado" });
        return;
      }
      if (!adversario || adversario.userId !== userId) {
        res.status(404).json({ sucesso: false, erro: "Adversário não encontrado" });
        return;
      }

      const partidas = await prisma.partida.findMany({
        where: {
          status: "CONCLUIDA",
          campeonato: { userId },
          OR: [
            { timeCasaId: id, timeForaId: adversarioId },
            { timeCasaId: adversarioId, timeForaId: id },
          ],
        },
        select: {
          id: true,
          dataRealizacao: true,
          timeCasaId: true, timeForaId: true,
          golsCasa: true, golsFora: true,
          faseMataMata: true, rodada: true,
          vencedorId: true, tipoDesempate: true,
          penaltisCasa: true, penaltisFora: true,
          campeonato: { select: { nome: true } },
        },
      });

      // Agrega da perspectiva de A (=:id) vs B (=adversário).
      let vitoriasA = 0, vitoriasB = 0, empates = 0, golsA = 0, golsB = 0;
      let maiorGoleadaA: { golsPro: number; golsContra: number; campeonatoNome: string } | null = null;
      let maiorGoleadaB: { golsPro: number; golsContra: number; campeonatoNome: string } | null = null;

      for (const p of partidas) {
        const ehCasaA = p.timeCasaId === id;
        const golsAp = ehCasaA ? (p.golsCasa ?? 0) : (p.golsFora ?? 0);
        const golsBp = ehCasaA ? (p.golsFora ?? 0) : (p.golsCasa ?? 0);
        golsA += golsAp;
        golsB += golsBp;

        if (p.vencedorId) {
          if (p.vencedorId === id) vitoriasA++;
          else                     vitoriasB++;
        } else if (golsAp > golsBp) vitoriasA++;
        else if (golsAp === golsBp) empates++;
        else                        vitoriasB++;

        const campeonatoNome = p.campeonato.nome;
        const diffA = golsAp - golsBp;
        if (diffA > 0 && (!maiorGoleadaA || diffA > (maiorGoleadaA.golsPro - maiorGoleadaA.golsContra))) {
          maiorGoleadaA = { golsPro: golsAp, golsContra: golsBp, campeonatoNome };
        }
        const diffB = golsBp - golsAp;
        if (diffB > 0 && (!maiorGoleadaB || diffB > (maiorGoleadaB.golsPro - maiorGoleadaB.golsContra))) {
          maiorGoleadaB = { golsPro: golsBp, golsContra: golsAp, campeonatoNome };
        }
      }

      // Lista de partidas: recente → antigo (sem data ao fim), desempate por id.
      const partidasOut = [...partidas]
        .sort((x, y) => {
          const dx = x.dataRealizacao ? x.dataRealizacao.getTime() : -Infinity;
          const dy = y.dataRealizacao ? y.dataRealizacao.getTime() : -Infinity;
          return (dy - dx) || y.id.localeCompare(x.id);
        })
        .map((p) => ({
          partidaId: p.id,
          campeonatoNome: p.campeonato.nome,
          data: p.dataRealizacao ? p.dataRealizacao.toISOString() : null,
          timeCasaId: p.timeCasaId,
          timeForaId: p.timeForaId,
          golsCasa: p.golsCasa,
          golsFora: p.golsFora,
          faseMataMata: p.faseMataMata,
          rodada: p.rodada,
          vencedorId: p.vencedorId,
          tipoDesempate: p.tipoDesempate,
          penaltisCasa: p.penaltisCasa,
          penaltisFora: p.penaltisFora,
        }));

      const jogos = partidas.length;

      // Descrição IA cacheada por par (texto simétrico, cita os dois nomes).
      const descricao = await obterDescricaoConfronto({
        jogos,
        empates,
        ladoA: {
          id, nome: time.nome, vitorias: vitoriasA, gols: golsA,
          maiorGoleada: maiorGoleadaA ? { golsPro: maiorGoleadaA.golsPro, golsContra: maiorGoleadaA.golsContra } : null,
        },
        ladoB: {
          id: adversarioId, nome: adversario.nome, vitorias: vitoriasB, gols: golsB,
          maiorGoleada: maiorGoleadaB ? { golsPro: maiorGoleadaB.golsPro, golsContra: maiorGoleadaB.golsContra } : null,
        },
      });

      res.json({
        sucesso: true,
        dados: {
          timeA: { id: time.id, nome: time.nome, foto: time.foto },
          timeB: { id: adversario.id, nome: adversario.nome, foto: adversario.foto },
          jogos,
          vitoriasA, vitoriasB, empates,
          golsA, golsB,
          maiorGoleadaA, maiorGoleadaB,
          partidas: partidasOut,
          descricao,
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