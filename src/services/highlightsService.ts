// src/services/highlightsService.ts
// Destaques automáticos derivados das estatísticas cumulativas.
//
// Recebe o output de calcularStatsTimes (já escopado ao usuário) e
// deriva os destaques sem queries adicionais ao banco.

import type { TeamStatsAgregado } from "./teamStatsService.js";

export type HighlightType =
  | "WIN_STREAK"
  | "UNBEATEN"
  | "BEST_ATTACK"
  | "BEST_DEFENSE"
  | "LOSS_STREAK"
  | "BIGGEST_WIN"
  | "TOP_SCORER_TEAM";

export interface Highlight {
  type: HighlightType;
  title: string;
  team: { id: string; nome: string; foto: string | null };
  value: string;
  tone: "primary" | "danger" | "warning" | "info";
  meta?: Record<string, unknown>;
}

export function calcularHighlights(stats: TeamStatsAgregado[]): Highlight[] {
  const out: Highlight[] = [];
  if (stats.length === 0) return out;

  // WIN_STREAK — maior sequência histórica de vitórias (≥ 2)
  const melhorStreak = [...stats].sort((a, b) => b.maiorSequenciaVitorias - a.maiorSequenciaVitorias)[0];
  if (melhorStreak && melhorStreak.maiorSequenciaVitorias >= 2) {
    out.push({
      type: "WIN_STREAK",
      title: "Melhor sequência de vitórias",
      team: team(melhorStreak),
      value: `${melhorStreak.maiorSequenciaVitorias} vitórias seguidas`,
      tone: "primary",
      meta: { streak: melhorStreak.maiorSequenciaVitorias },
    });
  }

  // UNBEATEN — ≥ 3 jogos e 0 derrotas; desempate: mais jogos
  const invictos = stats
    .filter((s) => s.jogos >= 3 && s.derrotas === 0)
    .sort((a, b) => b.jogos - a.jogos);
  if (invictos.length > 0) {
    const s = invictos[0]!;
    out.push({
      type: "UNBEATEN",
      title: "Time invicto",
      team: team(s),
      value: `${s.jogos} jogos, ${s.vitorias}V ${s.empates}E`,
      tone: "primary",
      meta: { jogos: s.jogos, vitorias: s.vitorias, empates: s.empates },
    });
  }

  // BEST_ATTACK — mais golsPro; desempate: menos jogos
  const ataques = stats
    .filter((s) => s.jogos > 0)
    .sort((a, b) => (b.golsPro - a.golsPro) || (a.jogos - b.jogos));
  if (ataques.length > 0 && ataques[0]!.golsPro > 0) {
    const s = ataques[0]!;
    out.push({
      type: "BEST_ATTACK",
      title: "Melhor ataque",
      team: team(s),
      value: `${s.golsPro} gols em ${s.jogos} jogos`,
      tone: "info",
      meta: { golsPro: s.golsPro, jogos: s.jogos },
    });
  }

  // BEST_DEFENSE — ≥ 3 jogos e menos golsContra
  const defesas = stats
    .filter((s) => s.jogos >= 3)
    .sort((a, b) => (a.golsContra - b.golsContra) || (b.jogos - a.jogos));
  if (defesas.length > 0) {
    const s = defesas[0]!;
    out.push({
      type: "BEST_DEFENSE",
      title: "Melhor defesa",
      team: team(s),
      value: `${s.golsContra} gols sofridos em ${s.jogos} jogos`,
      tone: "info",
      meta: { golsContra: s.golsContra, jogos: s.jogos },
    });
  }

  // LOSS_STREAK — sequência ATUAL de derrotas (≥ 2)
  const piorLoss = [...stats].sort((a, b) => b.sequenciaAtualDerrotas - a.sequenciaAtualDerrotas)[0];
  if (piorLoss && piorLoss.sequenciaAtualDerrotas >= 2) {
    out.push({
      type: "LOSS_STREAK",
      title: "Sequência atual de derrotas",
      team: team(piorLoss),
      value: `${piorLoss.sequenciaAtualDerrotas} derrotas seguidas`,
      tone: "danger",
      meta: { streak: piorLoss.sequenciaAtualDerrotas },
    });
  }

  // BIGGEST_WIN — maior diferença de gols em uma única partida
  let maiorDiff: { diff: number; s: TeamStatsAgregado } | null = null;
  for (const s of stats) {
    if (!s.maiorGoleadaAFavor) continue;
    const diff = s.maiorGoleadaAFavor.golsPro - s.maiorGoleadaAFavor.golsContra;
    if (!maiorDiff || diff > maiorDiff.diff) maiorDiff = { diff, s };
  }
  if (maiorDiff) {
    const g = maiorDiff.s.maiorGoleadaAFavor!;
    out.push({
      type: "BIGGEST_WIN",
      title: "Maior goleada",
      team: team(maiorDiff.s),
      value: `${g.golsPro} x ${g.golsContra}`,
      tone: "warning",
      meta: { partidaId: g.partidaId, golsPro: g.golsPro, golsContra: g.golsContra, adversarioId: g.adversarioId },
    });
  }

  // TOP_SCORER_TEAM — time com mais gols marcados em uma única partida
  let maiorGols: { gols: number; s: TeamStatsAgregado; partidaId: string; adversarioId: string } | null = null;
  for (const s of stats) {
    if (!s.maiorGoleadaAFavor) continue;
    if (!maiorGols || s.maiorGoleadaAFavor.golsPro > maiorGols.gols) {
      maiorGols = {
        gols: s.maiorGoleadaAFavor.golsPro,
        s,
        partidaId: s.maiorGoleadaAFavor.partidaId,
        adversarioId: s.maiorGoleadaAFavor.adversarioId,
      };
    }
  }
  if (maiorGols && maiorGols.gols > 0) {
    out.push({
      type: "TOP_SCORER_TEAM",
      title: "Maior artilheiro (time) em um jogo",
      team: team(maiorGols.s),
      value: `${maiorGols.gols} gols em uma partida`,
      tone: "info",
      meta: { partidaId: maiorGols.partidaId, gols: maiorGols.gols, adversarioId: maiorGols.adversarioId },
    });
  }

  return out;
}

function team(s: TeamStatsAgregado) {
  return { id: s.timeId, nome: s.timeNome, foto: s.timeFoto };
}
