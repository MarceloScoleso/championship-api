// src/services/resenhaService.ts
// Modo resenha — agrega os FATOS crus por time para o RANKING DE SHOTS.
//
// O backend NÃO calcula shots nem sabe quem "não bebe" — isso é client-side.
// Aqui só somamos os fatos de TODAS as partidas concluídas (fase de grupos E
// mata-mata, incluindo desempates) e o front aplica a fórmula de shots.

import prisma from "../lib/prisma.js";

export interface ShotsRankingItem {
  timeId: string;
  nome: string;
  foto: string | null;
  jogos: number;              // partidas CONCLUIDA que o time jogou (cada perna conta 1)
  golsContra: number;         // gols sofridos somados
  desempatesJogados: number;  // confrontos do time que foram a desempate
  desempatesPerdidos: number; // desses, quantos o time perdeu
}

interface Acumulado {
  jogos: number;
  golsContra: number;
  desempatesJogados: number;
  desempatesPerdidos: number;
}

export async function calcularShotsRanking(
  campeonatoId: string
): Promise<ShotsRankingItem[]> {
  const partidas = await prisma.partida.findMany({
    where: { campeonatoId, status: "CONCLUIDA" },
    select: {
      timeCasaId: true,
      timeForaId: true,
      golsCasa: true,
      golsFora: true,
      tipoDesempate: true,
      vencedorId: true,
    },
  });

  const acc = new Map<string, Acumulado>();
  const get = (timeId: string): Acumulado => {
    let a = acc.get(timeId);
    if (!a) {
      a = { jogos: 0, golsContra: 0, desempatesJogados: 0, desempatesPerdidos: 0 };
      acc.set(timeId, a);
    }
    return a;
  };

  for (const p of partidas) {
    const casa = get(p.timeCasaId);
    const fora = get(p.timeForaId);

    casa.jogos++;
    casa.golsContra += p.golsFora ?? 0;

    fora.jogos++;
    fora.golsContra += p.golsCasa ?? 0;

    // Ida e volta: o desempate (tipoDesempate/vencedorId) só fica na VOLTA,
    // então contar "por partida com tipoDesempate != null" já conta 1 desempate
    // por confronto, sem duplicar — não precisa agrupar ida+volta aqui.
    if (p.tipoDesempate && p.vencedorId) {
      casa.desempatesJogados++;
      fora.desempatesJogados++;
      const perdedor = p.vencedorId === p.timeCasaId ? fora : casa;
      perdedor.desempatesPerdidos++;
    }
  }

  if (acc.size === 0) return [];

  // Resolve nome/foto dos times que apareceram (mesmo padrão do partidasController).
  const timeIds = [...acc.keys()];
  const times = await prisma.time.findMany({
    where: { id: { in: timeIds } },
    select: { id: true, nome: true, foto: true },
  });
  const timesMap = Object.fromEntries(times.map((t) => [t.id, t]));

  return timeIds.map((timeId) => {
    const a = acc.get(timeId)!;
    const t = timesMap[timeId];
    return {
      timeId,
      nome: t?.nome ?? "",
      foto: t?.foto ?? null,
      jogos: a.jogos,
      golsContra: a.golsContra,
      desempatesJogados: a.desempatesJogados,
      desempatesPerdidos: a.desempatesPerdidos,
    };
  });
}
