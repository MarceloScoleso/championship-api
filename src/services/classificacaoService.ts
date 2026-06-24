// src/services/classificacaoService.ts — v4
// Orquestra: busca dados → resolve critérios → ordena → cacheia.
 
import type { CampeonatoTime, FaseMataMata } from "@prisma/client";
import  prisma  from "../lib/prisma.js";
import {
  type DadosTimeDesempate,
  type CriterioDesempate,
  CRITERIOS_PADRAO,
  compararTimes,
  resolverEmpateMultiplo,
} from "./criteriosDesempate.js";
import { resolverCriterios } from "./campeonatoService.js";
import { lerSnapshot, salvarSnapshot } from "./snapshotService.js";
 
// ══════════════════════════════════════════════════════════════
// TIPOS PÚBLICOS
// ══════════════════════════════════════════════════════════════
 
export interface LinhaClassificacao extends DadosTimeDesempate {
  posicao:  number;
  timeNome: string;
  timeFoto: string | null;
}
 
// ══════════════════════════════════════════════════════════════
// FUNÇÃO PRINCIPAL
// ══════════════════════════════════════════════════════════════
 
/**
 * Retorna a tabela de classificação ordenada.
 *
 * Fluxo:
 *   1. Tenta retornar do cache (snapshot)
 *   2. Se não existir: calcula, cacheia e retorna
 *
 * @param campeonatoId  ID do campeonato
 * @param grupoId       Filtra por grupo no formato MISTO
 * @param criteriosOverride  Sobrescreve critérios (uso interno/admin)
 * @param bypassCache   Força recálculo ignorando cache
 */
export async function calcularClassificacao(
  campeonatoId: string,
  grupoId?: string,
  criteriosOverride?: CriterioDesempate[],
  bypassCache = false
): Promise<LinhaClassificacao[]> {
  // ── 1. Cache ─────────────────────────────────────────────────
  if (!bypassCache && !criteriosOverride) {
    const cached = await lerSnapshot(campeonatoId, grupoId);
    if (cached) return cached;
  }
 
  // ── 2. Dados do campeonato ───────────────────────────────────
  const campeonato = await prisma.campeonato.findUnique({
    where: { id: campeonatoId },
    select: { sorteioSeed: true, criteriosDesempate: true },
  });
  if (!campeonato) throw new Error(`Campeonato ${campeonatoId} não encontrado`);
 
  const criterios = resolverCriterios(campeonato.criteriosDesempate, criteriosOverride);
 
  // ── 3. Entradas e partidas ───────────────────────────────────
  const entradas = await prisma.campeonatoTime.findMany({
    where: { campeonatoId, ...(grupoId ? { grupoId } : {}) },
    include: { time: true },
  });
 
  const partidas = await prisma.partida.findMany({
    where: {
      campeonatoId,
      status: "CONCLUIDA",
      faseMataMata: null,
      ...(grupoId ? { grupoId } : { grupoId: null }),
    },
    select: { timeCasaId: true, timeForaId: true, golsCasa: true, golsFora: true },
  });
 
  // ── 4. Ordena com mini-tabela ────────────────────────────────
  const dados = entradas.map(entradaParaDados);
  const ordenados = ordenarComMiniTabela(dados, partidas, campeonato.sorteioSeed, criterios);
 
  // ── 5. Formata resposta ──────────────────────────────────────
  const nomeMap = new Map(entradas.map((e) => [e.timeId, e.time]));
  const resultado: LinhaClassificacao[] = ordenados.map((d, idx) => {
    const time = nomeMap.get(d.timeId)!;
    return { ...d, posicao: idx + 1, timeNome: time.nome, timeFoto: time.foto };
  });
 
  // ── 6. Salva cache (best-effort — não falha a request se der erro) ──
  if (!criteriosOverride) {
    salvarSnapshot(campeonatoId, resultado, grupoId).catch(() => {});
  }
 
  return resultado;
}
 
// ══════════════════════════════════════════════════════════════
// ORDENAÇÃO COM MINI-TABELA
// ══════════════════════════════════════════════════════════════
 
function ordenarComMiniTabela(
  dados: DadosTimeDesempate[],
  partidas: { timeCasaId: string; timeForaId: string; golsCasa: number | null; golsFora: number | null }[],
  sorteioSeed: string,
  criterios: CriterioDesempate[]
): DadosTimeDesempate[] {
  const idxConfrontoDireto = criterios.indexOf("CONFRONTO_DIRETO" as CriterioDesempate);
  const criteriosPreConfrontos = idxConfrontoDireto > 0
    ? criterios.slice(0, idxConfrontoDireto)
    : criterios.slice(0, 3);
 
  const ctx = { partidas, sorteioSeed };
 
  const ordemInicial = [...dados].sort((a, b) =>
    compararTimes(a, b, ctx, criteriosPreConfrontos)
  );
 
  const grupos = agruparEmpatados(ordemInicial, ctx, criteriosPreConfrontos);
  const resultado: DadosTimeDesempate[] = [];
 
  for (const grupo of grupos) {
    if (grupo.length >= 3) {
      resultado.push(...resolverEmpateMultiplo(grupo, partidas, sorteioSeed, criterios));
    } else {
      resultado.push(...[...grupo].sort((a, b) => compararTimes(a, b, ctx, criterios)));
    }
  }
 
  return resultado;
}
 
function agruparEmpatados(
  ordenados: DadosTimeDesempate[],
  ctx: { partidas: { timeCasaId: string; timeForaId: string; golsCasa: number | null; golsFora: number | null }[]; sorteioSeed: string },
  criterios: CriterioDesempate[]
): DadosTimeDesempate[][] {
  if (ordenados.length === 0) return [];
  const grupos: DadosTimeDesempate[][] = [];
  let atual: DadosTimeDesempate[] = [ordenados[0]!];
 
  for (let i = 1; i < ordenados.length; i++) {
    const empatados = compararTimes(ordenados[i - 1]!, ordenados[i]!, ctx, criterios) === 0;
    if (empatados) {
      atual.push(ordenados[i]!);
    } else {
      grupos.push(atual);
      atual = [ordenados[i]!];
    }
  }
  grupos.push(atual);
  return grupos;
}
 
// ══════════════════════════════════════════════════════════════
// RECÁLCULO DE ESTATÍSTICAS (chamado dentro de transaction)
// ══════════════════════════════════════════════════════════════
 
export async function recalcularEstatisticasTime(
  campeonatoId: string,
  timeId: string,
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]
): Promise<void> {
  const partidas = await tx.partida.findMany({
    where: {
      campeonatoId,
      status: "CONCLUIDA",
      faseMataMata: null,
      OR: [{ timeCasaId: timeId }, { timeForaId: timeId }],
    },
    include: { estatisticaCasa: true, estatisticaFora: true },
  });
 
  let pontos = 0, jogos = 0, vitorias = 0, empates = 0, derrotas = 0;
  let golsPro = 0, golsContra = 0;
  let cartoesAmarelos = 0, cartoesVermelhos = 0;
  let chutesNoGol = 0, escanteios = 0, faltas = 0;
  let defesasGoleiro = 0, passesCompletos = 0, impedimentos = 0;
  let somaPosseBola = 0, jogosComPosse = 0;
 
  for (const p of partidas) {
    const ehCasa = p.timeCasaId === timeId;
    const meus   = ehCasa ? p.golsCasa! : p.golsFora!;
    const deles  = ehCasa ? p.golsFora! : p.golsCasa!;
    const estat  = ehCasa ? p.estatisticaCasa : p.estatisticaFora;
 
    jogos++;
    golsPro    += meus;
    golsContra += deles;
 
    if      (meus > deles)   { pontos += 3; vitorias++; }
    else if (meus === deles)  { pontos += 1; empates++; }
    else                      { derrotas++; }
 
    if (estat) {
      cartoesAmarelos  += estat.cartoesAmarelos  ?? 0;
      cartoesVermelhos += estat.cartoesVermelhos ?? 0;
      chutesNoGol      += estat.chutesNoGol      ?? 0;
      escanteios       += estat.escanteios       ?? 0;
      faltas           += estat.faltas           ?? 0;
      defesasGoleiro   += estat.defesasGoleiro   ?? 0;
      passesCompletos  += estat.passesCompletos  ?? 0;
      impedimentos     += estat.impedimentos     ?? 0;
      if (estat.posseBola != null) { somaPosseBola += estat.posseBola; jogosComPosse++; }
    }
  }
 
  await tx.campeonatoTime.update({
    where: { campeonatoId_timeId: { campeonatoId, timeId } },
    data: {
      pontos, jogos, vitorias, empates, derrotas,
      golsPro, golsContra, saldoGols: golsPro - golsContra,
      cartoesAmarelos, cartoesVermelhos, chutesNoGol,
      escanteios, faltas, defesasGoleiro, passesCompletos, impedimentos,
      posseBola: jogosComPosse > 0 ? somaPosseBola / jogosComPosse : 0,
    },
  });
}
 
// ══════════════════════════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════════════════════════
 
function entradaParaDados(
  e: CampeonatoTime & { time: { nome: string; foto: string | null } }
): DadosTimeDesempate {
  return {
    timeId: e.timeId, timeNome: e.time.nome, timeFoto: e.time.foto,
    pontos: e.pontos, jogos: e.jogos, vitorias: e.vitorias,
    empates: e.empates, derrotas: e.derrotas,
    golsPro: e.golsPro, golsContra: e.golsContra, saldoGols: e.saldoGols,
    cartoesAmarelos: e.cartoesAmarelos, cartoesVermelhos: e.cartoesVermelhos,
    chutesNoGol: e.chutesNoGol, posseBola: e.posseBola,
    escanteios: e.escanteios, faltas: e.faltas,
    defesasGoleiro:  (e as any).defesasGoleiro  ?? 0,
    passesCompletos: (e as any).passesCompletos ?? 0,
    impedimentos:    (e as any).impedimentos    ?? 0,
  };
}

// ══════════════════════════════════════════════════════════════
// COLOCAÇÃO FINAL (posicao) POR CAMPEONATO — os três formatos
// ══════════════════════════════════════════════════════════════
//
// Diferente de calcularClassificacao (tabela de pontos corridos / de grupo),
// este helper devolve a COLOCAÇÃO FINAL de cada time considerando o formato:
//   - PONTOS_CORRIDOS: posição na tabela.
//   - MATA_MATA: colocação pela fase de eliminação (1=campeão, 2=vice,
//     3/4 com disputa de 3º lugar, faixas 3/5/9 por empate técnico de fase).
//   - MISTO: mata-mata primeiro; eliminados nos grupos vêm depois, sequenciais.

// Profundidade das fases ranqueáveis (TERCEIRO_LUGAR é tratado à parte).
const RANK_FASE: Record<string, number> = {
  OITAVAS: 1,
  QUARTAS: 2,
  SEMI:    3,
  FINAL:   4,
};

// Colocação convencional pela fase mais profunda alcançada (empate técnico):
// finalistas 2, semifinalistas dividem o 3º, quartas o 5º, oitavas o 9º.
const COLOCACAO_POR_FASE: Record<string, number> = {
  FINAL:   2,
  SEMI:    3,
  QUARTAS: 5,
  OITAVAS: 9,
};

interface PartidaMata {
  id: string;
  idaId: string | null;
  faseMataMata: FaseMataMata | null;
  timeCasaId: string;
  timeForaId: string;
  golsCasa: number | null;
  golsFora: number | null;
  vencedorId: string | null;
}

interface Confronto {
  fase: FaseMataMata;
  timeA: string;
  timeB: string;
  vencedorId: string | null; // null = indefinido (empate sem decisão)
}

// Agrupa partidas em confrontos (ida e volta compartilham a chave idaId ?? id)
// e resolve o vencedor de cada um.
function resolverConfrontos(partidas: PartidaMata[]): Confronto[] {
  const grupos = new Map<string, PartidaMata[]>();
  for (const p of partidas) {
    const key = p.idaId ?? p.id;
    if (!grupos.has(key)) grupos.set(key, []);
    grupos.get(key)!.push(p);
  }

  const confrontos: Confronto[] = [];
  for (const legs of grupos.values()) {
    const base = legs[0]!;
    const fase = base.faseMataMata!;
    const timeA = base.timeCasaId;
    const timeB = base.timeForaId;

    // 1. vencedorId explícito em qualquer leg (penâltis/decisão) decide o confronto.
    let vencedorId: string | null = legs.find((l) => l.vencedorId)?.vencedorId ?? null;

    // 2. senão, agrega gols de cada time entre as legs.
    if (!vencedorId) {
      const agg = new Map<string, number>();
      for (const l of legs) {
        agg.set(l.timeCasaId, (agg.get(l.timeCasaId) ?? 0) + (l.golsCasa ?? 0));
        agg.set(l.timeForaId, (agg.get(l.timeForaId) ?? 0) + (l.golsFora ?? 0));
      }
      const a = agg.get(timeA) ?? 0;
      const b = agg.get(timeB) ?? 0;
      if      (a > b) vencedorId = timeA;
      else if (b > a) vencedorId = timeB;
      // empate sem vencedorId → indefinido (ignorado nas decisões de colocação)
    }

    confrontos.push({ fase, timeA, timeB, vencedorId });
  }
  return confrontos;
}

// Colocação pela fase de eliminação, dado o conjunto de partidas de mata-mata.
function colocacaoMataMata(
  partidas: PartidaMata[],
  campeaoId: string | null
): Map<string, number> {
  const confrontos = resolverConfrontos(partidas);
  const posicoes = new Map<string, number>();

  // Fases jogadas por time.
  const fasesJogadas = new Map<string, Set<FaseMataMata>>();
  const registrar = (t: string, f: FaseMataMata) => {
    if (!fasesJogadas.has(t)) fasesJogadas.set(t, new Set());
    fasesJogadas.get(t)!.add(f);
  };
  for (const c of confrontos) {
    registrar(c.timeA, c.fase);
    registrar(c.timeB, c.fase);
  }

  const terceiro = confrontos.find((c) => c.fase === "TERCEIRO_LUGAR");

  for (const [timeId, fases] of fasesJogadas) {
    // 1. campeão
    if (campeaoId && campeaoId === timeId) { posicoes.set(timeId, 1); continue; }
    // 2. jogou a final (e não é campeão) → vice
    if (fases.has("FINAL")) { posicoes.set(timeId, 2); continue; }
    // 3. jogou a disputa de 3º lugar → venceu = 3, perdeu = 4
    if (fases.has("TERCEIRO_LUGAR")) {
      posicoes.set(timeId, terceiro && terceiro.vencedorId === timeId ? 3 : 4);
      continue;
    }
    // 4-6. fase mais profunda alcançada (entre as ranqueáveis)
    let profunda: FaseMataMata | null = null;
    let maxRank = 0;
    for (const f of fases) {
      const r = RANK_FASE[f] ?? 0;
      if (r > maxRank) { maxRank = r; profunda = f; }
    }
    if (profunda) {
      const col = COLOCACAO_POR_FASE[profunda];
      if (col != null) posicoes.set(timeId, col);
    }
  }

  return posicoes;
}

export async function colocacoesFinais(
  campeonatoId: string
): Promise<{ posicoes: Map<string, number>; totalTimes: number }> {
  const campeonato = await prisma.campeonato.findUnique({
    where: { id: campeonatoId },
    select: { tipo: true, campeaoId: true },
  });
  if (!campeonato) return { posicoes: new Map(), totalTimes: 0 };

  const totalTimes = await prisma.campeonatoTime.count({ where: { campeonatoId } });

  // ── PONTOS_CORRIDOS: posição direta na tabela ─────────────────
  if (campeonato.tipo === "PONTOS_CORRIDOS") {
    const tabela = await calcularClassificacao(campeonatoId);
    const posicoes = new Map<string, number>();
    for (const l of tabela) posicoes.set(l.timeId, l.posicao);
    return { posicoes, totalTimes: tabela.length || totalTimes };
  }

  // Partidas de mata-mata (comum a MATA_MATA e MISTO).
  const partidasMata = await prisma.partida.findMany({
    where: { campeonatoId, status: "CONCLUIDA", faseMataMata: { not: null } },
    select: {
      id: true, idaId: true, faseMataMata: true,
      timeCasaId: true, timeForaId: true,
      golsCasa: true, golsFora: true, vencedorId: true,
    },
  });

  const posicoes = colocacaoMataMata(partidasMata, campeonato.campeaoId);

  // ── MATA_MATA puro: colocação só pela eliminação ──────────────
  if (campeonato.tipo === "MATA_MATA") {
    return { posicoes, totalTimes };
  }

  // ── MISTO: mata-mata primeiro; eliminados nos grupos depois ───
  const knockoutTimeIds = new Set<string>();
  for (const p of partidasMata) {
    knockoutTimeIds.add(p.timeCasaId);
    knockoutTimeIds.add(p.timeForaId);
  }

  const grupos = await prisma.grupo.findMany({
    where: { campeonatoId },
    include: { times: true },
  });

  const restantes: { timeId: string; pontos: number; saldoGols: number; golsPro: number }[] = [];
  const vistos = new Set<string>();
  for (const g of grupos) {
    const tabela = await calcularClassificacao(campeonatoId, g.id);
    for (const l of tabela) {
      if (knockoutTimeIds.has(l.timeId) || vistos.has(l.timeId)) continue;
      vistos.add(l.timeId);
      restantes.push({ timeId: l.timeId, pontos: l.pontos, saldoGols: l.saldoGols, golsPro: l.golsPro });
    }
  }

  restantes.sort((a, b) => {
    if (a.pontos    !== b.pontos)    return b.pontos    - a.pontos;
    if (a.saldoGols !== b.saldoGols) return b.saldoGols - a.saldoGols;
    return b.golsPro - a.golsPro;
  });

  let pos = knockoutTimeIds.size + 1;
  for (const r of restantes) posicoes.set(r.timeId, pos++);

  return { posicoes, totalTimes };
}