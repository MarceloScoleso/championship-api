// src/services/partidaService.ts
// Toda a lógica de negócio de partidas — auditoria, validação, recálculo.
// O controller só chama funções daqui e devolve a resposta HTTP.
 
import { Prisma } from "@prisma/client";
import  prisma  from "../lib/prisma.js";
import type { RegistrarResultadoInput } from "../types/schemas.js";
import { recalcularEstatisticasTime } from "./classificacaoService.js";
import { avancarFaseMataMata, gerarKnockoutMisto } from "./geracaoPartidasService.js";
import { atualizarStatusCampeonato, validarRegistroResultado } from "./campeonatoService.js";
import { invalidarSnapshot } from "./snapshotService.js";
import { NotFoundError, BadRequestError } from "../lib/errors.js";
import { eventBus } from "./eventBus.js";
 
// ══════════════════════════════════════════════════════════════
// TIPOS INTERNOS
// ══════════════════════════════════════════════════════════════
 
// Shape salvo nos logs de auditoria
interface SnapshotPartida {
  golsCasa:         number | null;
  golsFora:         number | null;
  status:           string;
  dataRealizacao:   Date | null;
  vencedorId:          string | null;
  tipoDesempate:       string | null;
  golsCasaProrrogacao: number | null;
  golsForaProrrogacao: number | null;
  penaltisCasa:        number | null;
  penaltisFora:        number | null;
  estatisticaCasa:  Record<string, unknown> | null;
  estatisticaFora:  Record<string, unknown> | null;
}
 
// ══════════════════════════════════════════════════════════════
// REGISTRAR / EDITAR RESULTADO
// ══════════════════════════════════════════════════════════════
 
export async function registrarResultado(
  partidaId: string,
  input: RegistrarResultadoInput
): Promise<void> {
  const partida = await prisma.partida.findUnique({
    where: { id: partidaId },
    include: {
      estatisticaCasa: true,
      estatisticaFora: true,
      campeonato: { select: { tipo: true, formatoMataMata: true } },
    },
  });

  if (!partida) throw new NotFoundError("Partida", partidaId);

  // ── Validações de integridade ────────────────────────────────
  validarRegistroResultado(partida);

  // ── Desempate de mata-mata ───────────────────────────────────
  // O gate só vale para partidas eliminatórias (faseMataMata != null).
  // Rodada / pontos corridos ignoram desempate por completo.
  await validarDesempateMataMata(partida, input);
 if (partida.status === "CONCLUIDA" && !input.permitirEdicao) {
  throw new BadRequestError(
    "Resultado já registrado. Use modo edição explícito.",
    "RESULT_ALREADY_SET"
  );
}
  // Bloqueia duplo-registro acidental (não edição intencional)
  // A edição intencional é detectada pelo status já CONCLUIDA
  // e permitida — mas logada com tipo "EDICAO"
  const tipoLog = partida.status === "CONCLUIDA" ? "EDICAO" : "REGISTRO";
 
  // ── Snapshot "antes" para auditoria ─────────────────────────
  const estadoAntes = capturarEstado(partida);
 
  await prisma.$transaction(async (tx) => {
    // ── Upsert estatísticas ──────────────────────────────────
    let estatCasaId = partida.estatisticaCasaId;
    let estatForaId = partida.estatisticaForaId;
 
    if (input.estatisticasCasa) {
      const data: Prisma.EstatisticaPartidaUpdateInput = limparUndefined({
  ...input.estatisticasCasa,
  timeId: partida.timeCasaId
}) as Prisma.EstatisticaPartidaUpdateInput;
    }
 
    if (input.estatisticasFora) {
      const data: Prisma.EstatisticaPartidaUpdateInput = limparUndefined({
  ...input.estatisticasFora,
  timeId: partida.timeForaId
}) as Prisma.EstatisticaPartidaUpdateInput;
    }
 
    // ── Atualiza partida ─────────────────────────────────────
    const partidaAtualizada = await tx.partida.update({
      where: { id: partidaId },
      data: {
        golsCasa: input.golsCasa,
        golsFora: input.golsFora,
        status: "CONCLUIDA",
        dataRealizacao: input.dataRealizacao ?? new Date(),
        estatisticaCasaId: estatCasaId,
        estatisticaForaId: estatForaId,
        // Desempate (mata-mata). Quando não informado, zera explicitamente
        // para que uma edição que removeu o desempate não deixe lixo antigo.
        vencedorId:          input.desempate?.vencedorId ?? null,
        tipoDesempate:       input.desempate?.tipo ?? null,
        golsCasaProrrogacao: input.desempate?.golsCasaProrrogacao ?? null,
        golsForaProrrogacao: input.desempate?.golsForaProrrogacao ?? null,
        penaltisCasa:        input.desempate?.penaltisCasa ?? null,
        penaltisFora:        input.desempate?.penaltisFora ?? null,
      },
      include: { estatisticaCasa: true, estatisticaFora: true },
    });
 
    // ── Log de auditoria ─────────────────────────────────────
    await tx.logPartida.create({
      data: {
        partidaId,
        tipo: tipoLog,
        antes: estadoAntes as any,
        depois: capturarEstado(partidaAtualizada) as any,
      },
    });
 
    // ── Recalcula classificação (só fase de grupos / pontos corridos) ──
    if (partida.faseMataMata === null) {
      await recalcularEstatisticasTime(partida.campeonatoId, partida.timeCasaId, tx);
      await recalcularEstatisticasTime(partida.campeonatoId, partida.timeForaId, tx);
    }
  });
 
  // ── Invalida snapshot (fora da tx — não crítico) ─────────────
  await invalidarSnapshot(partida.campeonatoId, partida.grupoId ?? undefined);
 
  // ── Avança fase do mata-mata se necessário ───────────────────
  if (partida.faseMataMata) {
    await verificarEAvancarFase(partida.campeonatoId, partida.faseMataMata);
  }
 
  // ── Misto: verifica fim da fase de grupos ────────────────────
  if (partida.faseMataMata === null && partida.grupoId) {
    await verificarFimFaseGrupos(partida.campeonatoId);
  }
 
  // ── Atualiza status do campeonato ────────────────────────────
  await atualizarStatusCampeonato(partida.campeonatoId);

  // ── Emite evento (SSE) ───────────────────────────────────────
  await emitirEvento("partida.resultado.registrado", partida.campeonatoId, {
    partidaId,
    campeonatoId: partida.campeonatoId,
  });
}

// ══════════════════════════════════════════════════════════════
// REMOVER RESULTADO
// ══════════════════════════════════════════════════════════════
 
export async function removerResultado(partidaId: string): Promise<void> {
  const partida = await prisma.partida.findUnique({
    where: { id: partidaId },
    include: { estatisticaCasa: true, estatisticaFora: true },
  });
 
  if (!partida) throw new NotFoundError("Partida", partidaId);
  
  if (partida.status === "PENDENTE") {
    throw new BadRequestError("Partida não tem resultado para remover", "NO_RESULT");
  }
  if (partida.status === "CANCELADA") {
    throw new BadRequestError("Não é possível remover resultado de partida cancelada", "PARTIDA_CANCELADA");
  }
 
  const estadoAntes = capturarEstado(partida);
 
  await prisma.$transaction(async (tx) => {
    // Remove FK primeiro para poder deletar estatísticas
    await tx.partida.update({
      where: { id: partidaId },
      data: { estatisticaCasaId: null, estatisticaForaId: null },
    });
 
    const idsEstat = [partida.estatisticaCasaId, partida.estatisticaForaId].filter(Boolean) as string[];
    if (idsEstat.length > 0) {
      await tx.estatisticaPartida.deleteMany({ where: { id: { in: idsEstat } } });
    }
 
    const partidaAtualizada = await tx.partida.update({
      where: { id: partidaId },
      data: {
        golsCasa: null, golsFora: null, status: "PENDENTE", dataRealizacao: null,
        // Limpa o desempate junto — senão um vencedorId órfão decidiria
        // o avanço de fase mesmo sem resultado registrado.
        vencedorId: null, tipoDesempate: null,
        golsCasaProrrogacao: null, golsForaProrrogacao: null,
        penaltisCasa: null, penaltisFora: null,
      },
    });
 
    await tx.logPartida.create({
      data: {
        partidaId,
        tipo: "REMOCAO",
        antes: estadoAntes as any,
        depois: capturarEstado({ ...partidaAtualizada, estatisticaCasa: null, estatisticaFora: null }) as any,
      },
    });
 
    if (partida.faseMataMata === null) {
      await recalcularEstatisticasTime(partida.campeonatoId, partida.timeCasaId, tx);
      await recalcularEstatisticasTime(partida.campeonatoId, partida.timeForaId, tx);
    }
  });
 
  await invalidarSnapshot(partida.campeonatoId, partida.grupoId ?? undefined);
  await atualizarStatusCampeonato(partida.campeonatoId);

  await emitirEvento("partida.resultado.removido", partida.campeonatoId, {
    partidaId,
    campeonatoId: partida.campeonatoId,
  });
}

// ══════════════════════════════════════════════════════════════
// EVENT BUS
// Resolve os usuários afetados (OWNER/ADMIN/VIEWER do campeonato)
// e publica no bus — o stream SSE entrega apenas para esses.
// ══════════════════════════════════════════════════════════════
async function emitirEvento(
  type: "partida.resultado.registrado" | "partida.resultado.removido" | "campeonato.atualizado",
  campeonatoId: string,
  payload: Record<string, unknown>
): Promise<void> {
  try {
    const membros = await prisma.campeonatoUser.findMany({
      where: { campeonatoId },
      select: { userId: true },
    });
    const userIds = [...new Set(membros.map((m) => m.userId))];
    if (userIds.length === 0) return;
    eventBus.publish({ type, userIds, payload });
  } catch {
    // Emissão de evento é best-effort — não deve quebrar a request principal.
  }
}

// ══════════════════════════════════════════════════════════════
// BUSCAR LOGS DE AUDITORIA
// ══════════════════════════════════════════════════════════════
 
export async function buscarLogsPartida(partidaId: string) {
  return prisma.logPartida.findMany({
    where: { partidaId },
    orderBy: { alteradoEm: "desc" },
  });
}
 
// ══════════════════════════════════════════════════════════════
// HELPERS PRIVADOS
// ══════════════════════════════════════════════════════════════
 
function capturarEstado(partida: {
  golsCasa: number | null;
  golsFora: number | null;
  status: string;
  dataRealizacao: Date | null;
  vencedorId?: string | null;
  tipoDesempate?: string | null;
  golsCasaProrrogacao?: number | null;
  golsForaProrrogacao?: number | null;
  penaltisCasa?: number | null;
  penaltisFora?: number | null;
  estatisticaCasa: Record<string, unknown> | null;
  estatisticaFora: Record<string, unknown> | null;
}): SnapshotPartida {
  return {
    golsCasa:       partida.golsCasa,
    golsFora:       partida.golsFora,
    status:         partida.status,
    dataRealizacao: partida.dataRealizacao,
    vencedorId:          partida.vencedorId ?? null,
    tipoDesempate:       partida.tipoDesempate ?? null,
    golsCasaProrrogacao: partida.golsCasaProrrogacao ?? null,
    golsForaProrrogacao: partida.golsForaProrrogacao ?? null,
    penaltisCasa:        partida.penaltisCasa ?? null,
    penaltisFora:        partida.penaltisFora ?? null,
    estatisticaCasa: partida.estatisticaCasa
      ? omitirCampos(partida.estatisticaCasa, ["partidaCasa", "partidaFora"])
      : null,
    estatisticaFora: partida.estatisticaFora
      ? omitirCampos(partida.estatisticaFora, ["partidaCasa", "partidaFora"])
      : null,
  };
}
 
// ── Desempate de mata-mata ────────────────────────────────────
// Valida o vencedor informado e aplica o GATE DE INTEGRIDADE: um
// confronto eliminatório que termina empatado E é decisivo exige
// `desempate`. Rodada / pontos corridos (faseMataMata === null) saem cedo.
async function validarDesempateMataMata(
  partida: {
    id: string;
    timeCasaId: string;
    timeForaId: string;
    idaId: string | null;
    faseMataMata: import("@prisma/client").FaseMataMata | null;
    campeonato: { tipo: string; formatoMataMata: string };
  },
  input: RegistrarResultadoInput
): Promise<void> {
  // Se veio desempate, o vencedor tem que ser um dos dois times da partida.
  if (input.desempate) {
    const { vencedorId } = input.desempate;
    if (vencedorId !== partida.timeCasaId && vencedorId !== partida.timeForaId) {
      throw new BadRequestError("Vencedor inválido", "DESEMPATE_VENCEDOR_INVALIDO");
    }
  }

  // Gate só se aplica a mata-mata.
  if (partida.faseMataMata === null) return;

  let empateDecisivo = false;

  if (partida.idaId) {
    // ── Volta (jogo 2): decide pelo agregado dos dois jogos. ──
    // Os mandos invertem entre ida e volta, então o time da casa da
    // ida é o visitante da volta (e vice-versa).
    const ida = await prisma.partida.findUnique({
      where: { id: partida.idaId },
      select: { golsCasa: true, golsFora: true },
    });
    if (ida) {
      const aggCasaIda = (ida.golsCasa ?? 0) + input.golsFora; // time mandante da ida
      const aggForaIda = (ida.golsFora ?? 0) + input.golsCasa; // time visitante da ida
      empateDecisivo = aggCasaIda === aggForaIda;
    }
  } else if (partida.campeonato.formatoMataMata === "IDA_E_VOLTA") {
    // ── Ida (jogo 1 de ida-e-volta): nunca decide sozinha. ──
    return;
  } else {
    // ── Jogo único: empate decisivo é simplesmente o placar igual. ──
    empateDecisivo = input.golsCasa === input.golsFora;
  }

  if (empateDecisivo && !input.desempate) {
    throw new BadRequestError(
      "Mata-mata empatado exige desempate",
      "DESEMPATE_OBRIGATORIO"
    );
  }
}

function limparUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as Partial<T>;
}
 
function omitirCampos<T extends object>(obj: T, campos: string[]): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([k]) => !campos.includes(k))
  );
}
 
async function verificarEAvancarFase(
  campeonatoId: string,
  fase: import("@prisma/client").FaseMataMata
): Promise<void> {
  const campeonato = await prisma.campeonato.findUnique({
    where: { id: campeonatoId },
    select: { formatoMataMata: true },
  });
  if (!campeonato) return;
 
  const pendentes = await prisma.partida.count({
    where: { campeonatoId, faseMataMata: fase, status: "PENDENTE" },
  });
 
  if (pendentes === 0) {
    await avancarFaseMataMata(campeonatoId, fase, campeonato.formatoMataMata);
  }
}
 
async function verificarFimFaseGrupos(campeonatoId: string): Promise<void> {
  const pendentes = await prisma.partida.count({
    where: { campeonatoId, faseMataMata: null, grupoId: { not: null }, status: "PENDENTE" },
  });
 
  if (pendentes === 0) {
    await gerarKnockoutMisto(campeonatoId);
  }
}
 