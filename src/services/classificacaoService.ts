// src/services/classificacaoService.ts — v4
// Orquestra: busca dados → resolve critérios → ordena → cacheia.
 
import type { CampeonatoTime } from "@prisma/client";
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