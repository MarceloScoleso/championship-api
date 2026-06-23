// src/services/oddsService.ts
// Motor de odds (probabilidades) para confrontos e campeão de um campeonato.
//
// NÃO é aposta: não há saldo nem risco. Calcula uma probabilidade a partir do
// histórico do usuário e a apresenta como odd decimal (odd = 1 / probabilidade),
// para o app montar um card compartilhável (story do Instagram / status do Zap).
//
// "Neutro que refina sozinho": com pouco/nenhum histórico as odds tendem ao
// equilíbrio (selo de prévia). Conforme os campeonatos/rodadas acontecem, o
// histórico cresce (calcularStatsTimes varre todas as partidas CONCLUIDAS do
// usuário) e as odds ficam mais afiadas — sem nenhum trabalho manual.

import prisma from "../lib/prisma.js";
import { BadRequestError } from "../lib/errors.js";
import { assertPermissao } from "./authorizationService.js";
import { calcularStatsTimes, type TeamStatsAgregado } from "./teamStatsService.js";

// ── Parâmetros do modelo (placeholder — fáceis de calibrar depois) ──
const CONF_K   = 10;    // nº de jogos para confiança "cheia"
const HOME_ADV = 0.05;  // leve vantagem do mandante
const DRAW_MAX = 0.30;  // teto da probabilidade de empate (quando times são parelhos)
const TEMP     = 3;     // "temperatura" do campeão: >1 favorece os mais fortes
const ODD_MIN  = 1.05;
const ODD_MAX  = 50;

type Confianca = "baixa" | "media" | "alta";

export interface TimeRef { timeId: string; nome: string; foto: string | null }

export interface ConfrontoOdds {
  partidaId: string;
  rodada: number | null;
  fase: string | null;
  casa: TimeRef;
  fora: TimeRef;
  odds: { casa: number; empate: number; fora: number };
  probabilidades: { casa: number; empate: number; fora: number };
  confianca: Confianca;
}

export interface CampeaoOdds extends TimeRef {
  odd: number;
  probabilidade: number;
}

export interface OddsCampeonato {
  campeonato: { id: string; nome: string; tipo: string; status: string };
  preview: boolean;           // true = baseado em pouco histórico (mostrar selo "prévia")
  confiancaGeral: Confianca;
  confrontos: ConfrontoOdds[];
  campeao: CampeaoOdds[];
}

// ══════════════════════════════════════════════════════════════
// FORÇA POR TIME (a partir do histórico agregado)
// ══════════════════════════════════════════════════════════════

interface ForcaTime { strength: number; conf: number }

/**
 * Converte as stats agregadas de um time em uma "força" ∈ [0,1] já encolhida
 * em direção a 0.5 conforme a confiança (poucos jogos ⇒ perto do neutro).
 */
function calcularForca(stats: TeamStatsAgregado | undefined): ForcaTime {
  if (!stats || stats.jogos === 0) return { strength: 0.5, conf: 0 };

  const aproveitamento = stats.aproveitamento; // 0..1 (pontos / jogos*3)
  const avgSaldo = stats.saldoGols / stats.jogos;
  const gdFactor = clamp((avgSaldo / 3 + 1) / 2, 0, 1); // saldo médio → 0..1

  const base = 0.7 * aproveitamento + 0.3 * gdFactor;
  const conf = clamp(stats.jogos / CONF_K, 0, 1);

  // Encolhimento bayesiano simples em direção ao neutro (0.5)
  const strength = 0.5 + (base - 0.5) * conf;
  return { strength: clamp(strength, 0.01, 0.99), conf };
}

function rotuloConfianca(conf: number): Confianca {
  if (conf < 0.25) return "baixa";
  if (conf < 0.6) return "media";
  return "alta";
}

// ══════════════════════════════════════════════════════════════
// ODDS DE UM CONFRONTO (1 x empate x 2)
// ══════════════════════════════════════════════════════════════

function oddsConfronto(casa: ForcaTime, fora: ForcaTime) {
  const sA = clamp(casa.strength + HOME_ADV, 0.01, 0.99);
  const sB = fora.strength;

  const pCasaCore = sA / (sA + sB); // prob. de o mandante ser superior
  const equilibrio = 1 - 2 * Math.abs(pCasaCore - 0.5); // 1 = parelho, 0 = desnível
  const pEmpate = DRAW_MAX * equilibrio;

  const pCasa = pCasaCore * (1 - pEmpate);
  const pFora = (1 - pCasaCore) * (1 - pEmpate);

  return {
    probabilidades: { casa: round4(pCasa), empate: round4(pEmpate), fora: round4(pFora) },
    odds: { casa: prob2odd(pCasa), empate: prob2odd(pEmpate), fora: prob2odd(pFora) },
    conf: Math.min(casa.conf, fora.conf),
  };
}

// ══════════════════════════════════════════════════════════════
// ENTRY POINT
// ══════════════════════════════════════════════════════════════

export async function calcularOddsCampeonato(
  campeonatoId: string,
  userId: string,
  rodadaFiltro?: number
): Promise<OddsCampeonato> {
  // Autorização: precisa ter acesso ao campeonato (qualquer papel)
  await assertPermissao(campeonatoId, userId, ["OWNER", "ADMIN", "VIEWER"]);

  const campeonato = await prisma.campeonato.findUniqueOrThrow({
    where: { id: campeonatoId },
    select: { id: true, nome: true, tipo: true, status: true, modoResenha: true },
  });

  // Modo resenha é definido na criação e é imutável. Sem ele, o motor de odds
  // simplesmente não existe para este campeonato.
  if (!campeonato.modoResenha) {
    throw new BadRequestError(
      "Este campeonato não foi criado com o modo resenha ativo",
      "MODO_RESENHA_INATIVO"
    );
  }

  // Times do campeonato (nome/foto) + partidas pendentes
  const [participacoes, partidas, statsTodos] = await Promise.all([
    prisma.campeonatoTime.findMany({
      where: { campeonatoId },
      select: { time: { select: { id: true, nome: true, foto: true } } },
    }),
    prisma.partida.findMany({
      where: { campeonatoId, status: "PENDENTE", ...(rodadaFiltro ? { rodada: rodadaFiltro } : {}) },
      select: { id: true, rodada: true, faseMataMata: true, timeCasaId: true, timeForaId: true },
      orderBy: [{ rodada: "asc" }, { criadoEm: "asc" }],
    }),
    // Histórico completo do usuário (todos os campeonatos) — base da força
    calcularStatsTimes({ userId }),
  ]);

  const refMap = new Map<string, TimeRef>();
  for (const p of participacoes) refMap.set(p.time.id, { timeId: p.time.id, nome: p.time.nome, foto: p.time.foto });

  const statsMap = new Map<string, TeamStatsAgregado>();
  for (const s of statsTodos) statsMap.set(s.timeId, s);

  const forcaMap = new Map<string, ForcaTime>();
  for (const timeId of refMap.keys()) forcaMap.set(timeId, calcularForca(statsMap.get(timeId)));

  // ── Confrontos ──────────────────────────────────────────────
  const confrontos: ConfrontoOdds[] = partidas.map((p) => {
    const casaRef = refMap.get(p.timeCasaId) ?? { timeId: p.timeCasaId, nome: "?", foto: null };
    const foraRef = refMap.get(p.timeForaId) ?? { timeId: p.timeForaId, nome: "?", foto: null };
    const fCasa = forcaMap.get(p.timeCasaId) ?? { strength: 0.5, conf: 0 };
    const fFora = forcaMap.get(p.timeForaId) ?? { strength: 0.5, conf: 0 };
    const r = oddsConfronto(fCasa, fFora);

    return {
      partidaId: p.id,
      rodada: p.rodada,
      fase: p.faseMataMata,
      casa: casaRef,
      fora: foraRef,
      odds: r.odds,
      probabilidades: r.probabilidades,
      confianca: rotuloConfianca(r.conf),
    };
  });

  // ── Campeão ─────────────────────────────────────────────────
  const campeao = calcularOddsCampeao(refMap, forcaMap);

  // ── Confiança geral / selo de prévia ────────────────────────
  const confs = [...forcaMap.values()].map((f) => f.conf);
  const confMedia = confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : 0;

  return {
    campeonato,
    preview: confMedia < 0.4,
    confiancaGeral: rotuloConfianca(confMedia),
    confrontos,
    campeao,
  };
}

function calcularOddsCampeao(
  refMap: Map<string, TimeRef>,
  forcaMap: Map<string, ForcaTime>
): CampeaoOdds[] {
  const pesos: { ref: TimeRef; peso: number }[] = [];
  for (const [timeId, ref] of refMap) {
    const f = forcaMap.get(timeId) ?? { strength: 0.5, conf: 0 };
    pesos.push({ ref, peso: Math.pow(f.strength, TEMP) });
  }
  const soma = pesos.reduce((a, p) => a + p.peso, 0) || 1;

  return pesos
    .map(({ ref, peso }) => {
      const prob = peso / soma;
      return { ...ref, probabilidade: round4(prob), odd: prob2odd(prob) };
    })
    .sort((a, b) => b.probabilidade - a.probabilidade);
}

// ══════════════════════════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════════════════════════

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
function round2(v: number): number { return Math.round(v * 100) / 100; }
function round4(v: number): number { return Math.round(v * 10000) / 10000; }
function prob2odd(p: number): number {
  if (p <= 0) return ODD_MAX;
  return clamp(round2(1 / p), ODD_MIN, ODD_MAX);
}
