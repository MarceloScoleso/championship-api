// src/services/criteriosDesempate.ts
//
// Sistema de critérios de desempate dinâmicos e configuráveis.
//
// DESIGN:
//   Cada critério é uma função pura (CriterioFn) que recebe dois times (a, b)
//   e retorna um número negativo, zero ou positivo — exatamente como Array.sort().
//   O pipeline aplica os critérios em ordem até encontrar um que diferencie.
//
// EXTENSIBILIDADE:
//   Para adicionar um novo critério:
//     1. Adicione o nome ao enum CriterioDesempate
//     2. Implemente a função em FUNCOES_CRITERIO
//     3. Adicione na ordem desejada em CRITERIOS_PADRAO
//   Nenhuma outra parte do código precisa mudar.
 
import crypto from "crypto";
 
// ══════════════════════════════════════════════════════════════
// TIPOS BASE
// ══════════════════════════════════════════════════════════════
 
/**
 * Snapshot dos dados de um time necessários para desempate.
 * Separado do model Prisma para que o sistema de critérios
 * seja independente de ORM — facilita testes unitários.
 */
export interface DadosTimeDesempate {
  timeId:           string;
  timeNome:         string;
  timeFoto:         string | null;
  pontos:           number;
  jogos:            number;
  vitorias:         number;
  empates:          number;
  derrotas:         number;
  golsPro:          number;
  golsContra:       number;
  saldoGols:        number;
  cartoesAmarelos:  number;
  cartoesVermelhos: number;
  chutesNoGol:      number;
  posseBola:        number;
  escanteios:       number;
  faltas:           number;
  defesasGoleiro:   number;
  passesCompletos:  number;
  impedimentos:     number;
}
 
/**
 * Partida simplificada — só o necessário para calcular confronto direto.
 */
export interface PartidaDesempate {
  timeCasaId: string;
  timeForaId: string;
  golsCasa:   number | null;
  golsFora:   number | null;
}
 
/**
 * Contexto passado para cada função de critério.
 * Contém dados externos que algumas funções precisam (partidas, seed).
 */
export interface ContextoDesempate {
  partidas:    PartidaDesempate[];  // todas as partidas da fase (para confronto direto)
  sorteioSeed: string;              // seed do campeonato para o critério de sorteio
}
 
/**
 * Assinatura de uma função de critério.
 * Igual ao callback do Array.sort: retorna negativo (a < b), 0 (empate), positivo (a > b).
 * Nota: "a > b" significa que B deve vir antes de A na tabela (sort descendente).
 */
export type CriterioFn = (
  a: DadosTimeDesempate,
  b: DadosTimeDesempate,
  ctx: ContextoDesempate
) => number;
 
// ══════════════════════════════════════════════════════════════
// ENUM DE CRITÉRIOS
// Nomes canônicos — usados como chave no mapa de funções e
// como valor configurável por campeonato no futuro.
// ══════════════════════════════════════════════════════════════
export enum CriterioDesempate {
  PONTOS              = "PONTOS",
  SALDO_GOLS          = "SALDO_GOLS",
  GOLS_PRO            = "GOLS_PRO",
  CONFRONTO_DIRETO    = "CONFRONTO_DIRETO",
  CARTOES_VERMELHOS   = "CARTOES_VERMELHOS",
  CARTOES_AMARELOS    = "CARTOES_AMARELOS",
  CHUTES_NO_GOL       = "CHUTES_NO_GOL",
  POSSE_BOLA          = "POSSE_BOLA",
  ESCANTEIOS          = "ESCANTEIOS",
  FALTAS              = "FALTAS",
  DEFESAS_GOLEIRO     = "DEFESAS_GOLEIRO",
  PASSES_COMPLETOS    = "PASSES_COMPLETOS",
  IMPEDIMENTOS        = "IMPEDIMENTOS",
  SORTEIO             = "SORTEIO",
}
 
// ══════════════════════════════════════════════════════════════
// IMPLEMENTAÇÕES DOS CRITÉRIOS
// Convenção de sinal:
//   - retorna positivo → B vem antes de A (B é melhor)
//   - retorna negativo → A vem antes de B (A é melhor)
//   - retorna 0       → empatado nesse critério
// ══════════════════════════════════════════════════════════════
 
/** 1. Mais pontos é melhor */
const criterionPontos: CriterioFn = (a, b) =>
  b.pontos - a.pontos;
 
/** 2. Maior saldo de gols é melhor */
const criterionSaldoGols: CriterioFn = (a, b) =>
  b.saldoGols - a.saldoGols;
 
/** 3. Mais gols marcados é melhor */
const criterionGolsPro: CriterioFn = (a, b) =>
  b.golsPro - a.golsPro;
 
/**
 * 4. Confronto direto entre dois times.
 *    Calcula o saldo de gols de A contra B em todas as partidas
 *    entre eles. Retorna positivo se B tem vantagem.
 *
 *    ATENÇÃO: este critério funciona diretamente para 2 times.
 *    Para 3+ times empatados, use resolverEmpateMultiplo() que
 *    constrói uma mini-tabela e aplica o pipeline completo.
 */
const criterionConfrontoDireto: CriterioFn = (a, b, ctx) => {
  let saldoA = 0;
 
  for (const p of ctx.partidas) {
    const eAvsB = p.timeCasaId === a.timeId && p.timeForaId === b.timeId;
    const eBvsA = p.timeCasaId === b.timeId && p.timeForaId === a.timeId;
 
    if (!eAvsB && !eBvsA) continue;
    if (p.golsCasa === null || p.golsFora === null) continue;
 
    if (eAvsB) saldoA += p.golsCasa - p.golsFora;
    if (eBvsA) saldoA += p.golsFora - p.golsCasa;
  }
 
  return -saldoA; // negativo quando A tem vantagem
};
 
/** 5. Menos cartões vermelhos é melhor */
const criterionCartoesVermelhos: CriterioFn = (a, b) =>
  a.cartoesVermelhos - b.cartoesVermelhos;
 
/** 6. Menos cartões amarelos é melhor */
const criterionCartoesAmarelos: CriterioFn = (a, b) =>
  a.cartoesAmarelos - b.cartoesAmarelos;
 
/** 7. Mais chutes no gol é melhor */
const criterionChutesNoGol: CriterioFn = (a, b) =>
  b.chutesNoGol - a.chutesNoGol;
 
/** 8. Maior posse de bola média é melhor */
const criterionPosseBola: CriterioFn = (a, b) =>
  b.posseBola - a.posseBola;
 
/** 9. Mais escanteios é melhor */
const criterionEscanteios: CriterioFn = (a, b) =>
  b.escanteios - a.escanteios;
 
/** 10. Menos faltas é melhor */
const criterionFaltas: CriterioFn = (a, b) =>
  a.faltas - b.faltas;
 
/** Bônus: mais defesas do goleiro é melhor */
const criterionDefesasGoleiro: CriterioFn = (a, b) =>
  b.defesasGoleiro - a.defesasGoleiro;
 
/** Bônus: mais passes completos é melhor */
const criterionPassesCompletos: CriterioFn = (a, b) =>
  b.passesCompletos - a.passesCompletos;
 
/** Bônus: menos impedimentos é melhor */
const criterionImpedimentos: CriterioFn = (a, b) =>
  a.impedimentos - b.impedimentos;
 
/**
 * 11. SORTEIO DETERMINÍSTICO PERSISTIDO
 *
 * Como funciona:
 *   - Cada campeonato tem um `sorteioSeed` único gerado no momento da criação
 *   - Para comparar A e B, calculamos HMAC-SHA256(seed, timeId) para cada um
 *   - Ordenamos lexicograficamente pelos hashes resultantes
 *
 * Propriedades:
 *   ✓ Determinístico: mesmo resultado entre todas as execuções
 *   ✓ Justo: o hash distribui uniformemente (pseudo-aleatório com seed)
 *   ✓ Diferente por campeonato: o seed muda tudo
 *   ✓ Imutável: o seed é fixo após a criação do campeonato
 */
const criterionSorteio: CriterioFn = (a, b, ctx) => {
  const hashA = hashComSeed(ctx.sorteioSeed, a.timeId);
  const hashB = hashComSeed(ctx.sorteioSeed, b.timeId);
  return hashA.localeCompare(hashB);
};
 
function hashComSeed(seed: string, timeId: string): string {
  return crypto
    .createHmac("sha256", seed)
    .update(timeId)
    .digest("hex");
}
 
// ══════════════════════════════════════════════════════════════
// MAPA DE FUNÇÕES
// Conecta o enum à implementação. Único lugar a editar ao
// adicionar um novo critério.
// ══════════════════════════════════════════════════════════════
export const FUNCOES_CRITERIO: Record<CriterioDesempate, CriterioFn> = {
  [CriterioDesempate.PONTOS]:            criterionPontos,
  [CriterioDesempate.SALDO_GOLS]:        criterionSaldoGols,
  [CriterioDesempate.GOLS_PRO]:          criterionGolsPro,
  [CriterioDesempate.CONFRONTO_DIRETO]:  criterionConfrontoDireto,
  [CriterioDesempate.CARTOES_VERMELHOS]: criterionCartoesVermelhos,
  [CriterioDesempate.CARTOES_AMARELOS]:  criterionCartoesAmarelos,
  [CriterioDesempate.CHUTES_NO_GOL]:     criterionChutesNoGol,
  [CriterioDesempate.POSSE_BOLA]:        criterionPosseBola,
  [CriterioDesempate.ESCANTEIOS]:        criterionEscanteios,
  [CriterioDesempate.FALTAS]:            criterionFaltas,
  [CriterioDesempate.DEFESAS_GOLEIRO]:   criterionDefesasGoleiro,
  [CriterioDesempate.PASSES_COMPLETOS]:  criterionPassesCompletos,
  [CriterioDesempate.IMPEDIMENTOS]:      criterionImpedimentos,
  [CriterioDesempate.SORTEIO]:           criterionSorteio,
};
 
// ══════════════════════════════════════════════════════════════
// ORDEM PADRÃO DOS CRITÉRIOS
// Altera aqui para mudar a ordem globalmente.
// No futuro: salvar no banco por campeonato e passar como parâmetro.
// ══════════════════════════════════════════════════════════════
export const CRITERIOS_PADRAO: CriterioDesempate[] = [
  CriterioDesempate.PONTOS,
  CriterioDesempate.SALDO_GOLS,
  CriterioDesempate.GOLS_PRO,
  CriterioDesempate.CONFRONTO_DIRETO,   // mini-tabela resolve antes desse ponto
  CriterioDesempate.CARTOES_VERMELHOS,
  CriterioDesempate.CARTOES_AMARELOS,
  CriterioDesempate.CHUTES_NO_GOL,
  CriterioDesempate.POSSE_BOLA,
  CriterioDesempate.ESCANTEIOS,
  CriterioDesempate.FALTAS,
  CriterioDesempate.SORTEIO,            // sempre o último
];
 
// ══════════════════════════════════════════════════════════════
// PIPELINE DE COMPARAÇÃO
// Aplica os critérios em ordem, parando no primeiro que diferencia.
// ══════════════════════════════════════════════════════════════
 
/**
 * Compara dois times aplicando os critérios na ordem recebida.
 * Retorna o resultado do primeiro critério não-zero.
 */
export function compararTimes(
  a: DadosTimeDesempate,
  b: DadosTimeDesempate,
  ctx: ContextoDesempate,
  criterios: CriterioDesempate[] = CRITERIOS_PADRAO
): number {
  for (const criterio of criterios) {
    const fn = FUNCOES_CRITERIO[criterio];
    const resultado = fn(a, b, ctx);
    if (resultado !== 0) return resultado;
  }
  return 0; // absolutamente idênticos em todos os critérios
}
 
// ══════════════════════════════════════════════════════════════
// MINI-TABELA DE DESEMPATE (confronto direto entre 3+ times)
//
// ALGORITMO:
//   Dados N times empatados nos critérios gerais (ex: pontos iguais):
//
//   1. Filtra apenas as partidas disputadas ENTRE esses times (ignora jogos
//      contra times fora do grupo empatado)
//
//   2. Reconstrói os contadores básicos (pontos, saldo, gols pró) considerando
//      apenas essas partidas filtradas — chamamos isso de "mini-tabela"
//
//   3. Aplica o pipeline completo de critérios na mini-tabela
//      (exceto PONTOS/SALDO/GOLS_PRO globais que já foram usados para chegar aqui)
//
//   4. Retorna a ordem final dos times dentro do grupo empatado
//
// POR QUE NÃO RECURSÃO INFINITA?
//   O critério CONFRONTO_DIRETO dentro da mini-tabela filtra apenas partidas
//   entre os 2 times sendo comparados naquele momento — não reentra na mini-tabela.
//   O pipeline sempre termina no SORTEIO como fallback.
// ══════════════════════════════════════════════════════════════
 
/**
 * Resolve o desempate entre 3 ou mais times usando mini-tabela.
 * Retorna os times ordenados.
 */
export function resolverEmpateMultiplo(
  empatados: DadosTimeDesempate[],
  todasAsPartidas: PartidaDesempate[],
  sorteioSeed: string,
  criterios: CriterioDesempate[] = CRITERIOS_PADRAO
): DadosTimeDesempate[] {
  if (empatados.length <= 1) return empatados;
 
  // 1. Filtra apenas partidas entre os times do grupo empatado
  const idsEmpatados = new Set(empatados.map((t) => t.timeId));
  const partidasEntreEmpatados = todasAsPartidas.filter(
    (p) => idsEmpatados.has(p.timeCasaId) && idsEmpatados.has(p.timeForaId)
  );
 
  // 2. Calcula mini-tabela — pontos/saldo/golsPro apenas nesses jogos
  const miniTabela = new Map<string, MiniLinha>(
    empatados.map((t) => [t.timeId, criarMiniLinha(t)])
  );
 
  for (const p of partidasEntreEmpatados) {
    if (p.golsCasa === null || p.golsFora === null) continue;
 
    const casa = miniTabela.get(p.timeCasaId);
    const fora = miniTabela.get(p.timeForaId);
    if (!casa || !fora) continue;
 
    casa.golsPro    += p.golsCasa;
    casa.golsContra += p.golsFora;
    fora.golsPro    += p.golsFora;
    fora.golsContra += p.golsCasa;
 
    if (p.golsCasa > p.golsFora)      { casa.pontos += 3; }
    else if (p.golsCasa === p.golsFora) { casa.pontos += 1; fora.pontos += 1; }
    else                               { fora.pontos += 3; }
  }
 
  // 3. Mescla dados da mini-tabela nos DadosTimeDesempate para comparação
  // Os campos gerais (cartões, posse, etc.) vêm do acumulado total do campeonato.
  // Apenas pontos/saldo/golsPro são substituídos pela mini-tabela.
  const dadosMiniTabela: DadosTimeDesempate[] = empatados.map((t) => {
    const mini = miniTabela.get(t.timeId)!;
    return {
      ...t,
      pontos:    mini.pontos,
      golsPro:   mini.golsPro,
      golsContra: mini.golsContra,
      saldoGols: mini.golsPro - mini.golsContra,
    };
  });
 
  // 4. Ordena com o pipeline completo usando partidas filtradas (confronto direto
  //    dentro da mini-tabela compara apenas jogos entre os empatados)
  const ctx: ContextoDesempate = {
    partidas: partidasEntreEmpatados,
    sorteioSeed,
  };
 
  return [...dadosMiniTabela].sort((a, b) =>
    compararTimes(a, b, ctx, criterios)
  );
}
 
// ── Estrutura interna da mini-tabela ─────────────────────────
interface MiniLinha {
  pontos:     number;
  golsPro:    number;
  golsContra: number;
}
 
function criarMiniLinha(t: DadosTimeDesempate): MiniLinha {
  return { pontos: 0, golsPro: 0, golsContra: 0 };
}