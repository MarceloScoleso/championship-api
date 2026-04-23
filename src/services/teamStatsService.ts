// src/services/teamStatsService.ts
// Agregação cumulativa de estatísticas por time a partir de partidas CONCLUIDAS.
//
// Uma única query para N times: O(1) ao banco, O(P) em memória (P = partidas).
// Reaproveitado por:
//   - GET /times/:id/stats            (um time, todas as partidas visíveis do usuário)
//   - GET /ranking-global             (todos os times do usuário)
//   - GET /highlights                 (varre métricas derivadas)

import prisma from "../lib/prisma.js";
import type { Prisma } from "@prisma/client";

export interface TeamStatsFiltros {
  userId: string;
  timeIds?: string[] | undefined;              // se omitido, todos os times que participam dos campeonatos do usuário
  campeonatoIds?: string[] | undefined;        // se omitido, todos os campeonatos do usuário (filtrados pelos params abaixo)
  desde?: Date | undefined;
  ate?: Date | undefined;
  tipo?: "PONTOS_CORRIDOS" | "MATA_MATA" | "MISTO" | undefined;
  temporada?: string | undefined;
}

export interface TeamStatsAgregado {
  timeId: string;
  timeNome: string;
  timeFoto: string | null;
  jogos: number;
  vitorias: number;
  empates: number;
  derrotas: number;
  golsPro: number;
  golsContra: number;
  saldoGols: number;
  pontos: number;
  campeonatos: number;
  aproveitamento: number;          // 4 casas
  maiorSequenciaVitorias: number;
  sequenciaAtualDerrotas: number;
  titulos: number;
  maiorGoleadaAFavor:  GoleadaInfo | null;
  maiorGoleadaSofrida: GoleadaInfo | null;
  partidasOrdenadas: PartidaLight[]; // para recálculos e "ultimas partidas"
}

export interface GoleadaInfo {
  partidaId: string;
  golsPro: number;
  golsContra: number;
  adversarioId: string;
}

interface PartidaLight {
  id: string;
  campeonatoId: string;
  timeCasaId: string;
  timeForaId: string;
  golsCasa: number | null;
  golsFora: number | null;
  dataRealizacao: Date | null;
  rodada: number | null;
}

// ══════════════════════════════════════════════════════════════
// ENTRY POINT
// ══════════════════════════════════════════════════════════════

export async function calcularStatsTimes(
  filtros: TeamStatsFiltros
): Promise<TeamStatsAgregado[]> {
  // 1. resolve lista de campeonatos do usuário considerando filtros
  const whereCamp = {
    userId: filtros.userId,
    ...(filtros.campeonatoIds && filtros.campeonatoIds.length > 0
      ? { id: { in: filtros.campeonatoIds } }
      : {}),
    ...(filtros.tipo      ? { tipo: filtros.tipo }           : {}),
    ...(filtros.temporada ? { temporada: filtros.temporada } : {}),
  } as Prisma.CampeonatoWhereInput;
  const campeonatos = await prisma.campeonato.findMany({
    where: whereCamp,
    select: { id: true, campeaoId: true },
  });
  const idsCampeonato = campeonatos.map((c) => c.id);

  if (idsCampeonato.length === 0) {
    return materializarTimes(filtros, new Map(), new Map(), new Map());
  }

  // 2. resolve times relevantes (todos os participantes, ou subset)
  const whereTimes: Prisma.CampeonatoTimeWhereInput = {
    campeonatoId: { in: idsCampeonato },
    ...(filtros.timeIds && filtros.timeIds.length > 0
      ? { timeId: { in: filtros.timeIds } }
      : {}),
  };
  const participacoes = await prisma.campeonatoTime.findMany({
    where: whereTimes,
    select: { timeId: true, campeonatoId: true, time: { select: { id: true, nome: true, foto: true } } },
  });

  // Map timeId -> {nome, foto, campeonatosSet}
  const timesMap = new Map<string, { nome: string; foto: string | null; campeonatos: Set<string> }>();
  for (const p of participacoes) {
    const ex = timesMap.get(p.timeId);
    if (ex) ex.campeonatos.add(p.campeonatoId);
    else timesMap.set(p.timeId, {
      nome: p.time.nome,
      foto: p.time.foto,
      campeonatos: new Set([p.campeonatoId]),
    });
  }

  // Se o filtro `timeIds` foi passado e algum time não tem participação,
  // ainda queremos retorná-lo com zeros
  if (filtros.timeIds) {
    const faltantes = filtros.timeIds.filter((id) => !timesMap.has(id));
    if (faltantes.length > 0) {
      const extras = await prisma.time.findMany({
        where: { id: { in: faltantes } },
        select: { id: true, nome: true, foto: true },
      });
      for (const t of extras) {
        timesMap.set(t.id, { nome: t.nome, foto: t.foto, campeonatos: new Set() });
      }
    }
  }

  // 3. busca todas as partidas concluidas em uma única query
  const wherePartida: Prisma.PartidaWhereInput = {
    campeonatoId: { in: idsCampeonato },
    status: "CONCLUIDA",
    ...(filtros.timeIds && filtros.timeIds.length > 0
      ? { OR: [{ timeCasaId: { in: filtros.timeIds } }, { timeForaId: { in: filtros.timeIds } }] }
      : {}),
    ...(filtros.desde || filtros.ate
      ? {
          dataRealizacao: {
            ...(filtros.desde ? { gte: filtros.desde } : {}),
            ...(filtros.ate   ? { lte: filtros.ate }   : {}),
          },
        }
      : {}),
  };
  const partidas = await prisma.partida.findMany({
    where: wherePartida,
    select: {
      id: true, campeonatoId: true,
      timeCasaId: true, timeForaId: true,
      golsCasa: true, golsFora: true,
      dataRealizacao: true, rodada: true,
    },
  });

  // 4. indexa partidas por time e ordena (dataRealizacao asc; fallback rodada/id)
  const partidasPorTime = new Map<string, PartidaLight[]>();
  for (const p of partidas) {
    for (const tid of [p.timeCasaId, p.timeForaId]) {
      if (filtros.timeIds && !filtros.timeIds.includes(tid)) continue;
      if (!timesMap.has(tid)) continue;
      if (!partidasPorTime.has(tid)) partidasPorTime.set(tid, []);
      partidasPorTime.get(tid)!.push(p);
    }
  }
  for (const lista of partidasPorTime.values()) {
    lista.sort(compararPartidaCronologica);
  }

  // 5. títulos por time (campeaoId)
  const titulosPorTime = new Map<string, number>();
  for (const c of campeonatos) {
    if (c.campeaoId) titulosPorTime.set(c.campeaoId, (titulosPorTime.get(c.campeaoId) ?? 0) + 1);
  }

  return materializarTimes(filtros, timesMap, partidasPorTime, titulosPorTime);
}

// ══════════════════════════════════════════════════════════════
// CONSTRUÇÃO DO RESULTADO FINAL
// ══════════════════════════════════════════════════════════════

function materializarTimes(
  _filtros: TeamStatsFiltros,
  timesMap: Map<string, { nome: string; foto: string | null; campeonatos: Set<string> }>,
  partidasPorTime: Map<string, PartidaLight[]>,
  titulosPorTime: Map<string, number>
): TeamStatsAgregado[] {
  const resultado: TeamStatsAgregado[] = [];

  for (const [timeId, meta] of timesMap) {
    const lista = partidasPorTime.get(timeId) ?? [];
    let jogos = 0, vitorias = 0, empates = 0, derrotas = 0;
    let golsPro = 0, golsContra = 0, pontos = 0;
    let maiorSequenciaVitorias = 0, sequenciaAtualVitorias = 0;
    let sequenciaAtualDerrotas = 0;
    let maiorAFavor: GoleadaInfo | null = null;
    let maiorSofrida: GoleadaInfo | null = null;

    for (const p of lista) {
      const ehCasa = p.timeCasaId === timeId;
      const meus  = ehCasa ? (p.golsCasa ?? 0) : (p.golsFora ?? 0);
      const deles = ehCasa ? (p.golsFora ?? 0) : (p.golsCasa ?? 0);
      const adversarioId = ehCasa ? p.timeForaId : p.timeCasaId;

      jogos++;
      golsPro    += meus;
      golsContra += deles;

      if (meus > deles) {
        vitorias++; pontos += 3;
        sequenciaAtualVitorias++;
        sequenciaAtualDerrotas = 0;
        if (sequenciaAtualVitorias > maiorSequenciaVitorias) maiorSequenciaVitorias = sequenciaAtualVitorias;
        const diff = meus - deles;
        if (!maiorAFavor || diff > (maiorAFavor.golsPro - maiorAFavor.golsContra)) {
          maiorAFavor = { partidaId: p.id, golsPro: meus, golsContra: deles, adversarioId };
        }
      } else if (meus === deles) {
        empates++; pontos += 1;
        sequenciaAtualVitorias = 0;
        sequenciaAtualDerrotas = 0;
      } else {
        derrotas++;
        sequenciaAtualVitorias = 0;
        sequenciaAtualDerrotas++;
        const diff = deles - meus;
        if (!maiorSofrida || diff > (maiorSofrida.golsContra - maiorSofrida.golsPro)) {
          maiorSofrida = { partidaId: p.id, golsPro: meus, golsContra: deles, adversarioId };
        }
      }
    }

    const saldoGols = golsPro - golsContra;
    const aproveitamento = jogos > 0 ? Math.round((pontos / (jogos * 3)) * 10000) / 10000 : 0;

    resultado.push({
      timeId,
      timeNome: meta.nome,
      timeFoto: meta.foto,
      jogos, vitorias, empates, derrotas,
      golsPro, golsContra, saldoGols, pontos,
      campeonatos: meta.campeonatos.size,
      aproveitamento,
      maiorSequenciaVitorias,
      sequenciaAtualDerrotas,
      titulos: titulosPorTime.get(timeId) ?? 0,
      maiorGoleadaAFavor: maiorAFavor,
      maiorGoleadaSofrida: maiorSofrida,
      partidasOrdenadas: lista,
    });
  }

  return resultado;
}

// ══════════════════════════════════════════════════════════════
// COMPARADOR DE PARTIDAS
// dataRealizacao asc, nulls last; desempate por (rodada, id) determinístico.
// ══════════════════════════════════════════════════════════════
function compararPartidaCronologica(a: PartidaLight, b: PartidaLight): number {
  const da = a.dataRealizacao ? a.dataRealizacao.getTime() : Number.POSITIVE_INFINITY;
  const db = b.dataRealizacao ? b.dataRealizacao.getTime() : Number.POSITIVE_INFINITY;
  if (da !== db) return da - db;
  const ra = a.rodada ?? Number.POSITIVE_INFINITY;
  const rb = b.rodada ?? Number.POSITIVE_INFINITY;
  if (ra !== rb) return ra - rb;
  return a.id.localeCompare(b.id);
}

// ══════════════════════════════════════════════════════════════
// COMPARADOR DE RANKING (pontos desc, saldoGols desc, golsPro desc, nome asc)
// ══════════════════════════════════════════════════════════════
export function compararRanking(a: TeamStatsAgregado, b: TeamStatsAgregado): number {
  if (a.pontos    !== b.pontos)    return b.pontos    - a.pontos;
  if (a.saldoGols !== b.saldoGols) return b.saldoGols - a.saldoGols;
  if (a.golsPro   !== b.golsPro)   return b.golsPro   - a.golsPro;
  return a.timeNome.localeCompare(b.timeNome);
}
