// src/services/geracaoPartidasService.ts
// Serviço responsável por gerar automaticamente as partidas de um campeonato.
//
// PONTOS CORRIDOS: algoritmo round-robin (todos contra todos, 1 ou 2 turnos)
// MATA-MATA:       chaveamento com bye quando necessário
// MISTO:           divide times em grupos → round-robin por grupo →
//                  classifica melhores → gera mata-mata
 
import { Prisma, PrismaClient, FaseMataMata } from "@prisma/client";
import prisma from "../lib/prisma.js";
 
type Tx = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;
 
// ══════════════════════════════════════════════════════════════
// ENTRADA PÚBLICA
// ══════════════════════════════════════════════════════════════
 
export async function gerarPartidas(
  campeonatoId: string,
  opcoes: { numeroDePorGrupos?: number | undefined } = {}
): Promise<void> {
  const campeonato = await prisma.campeonato.findUnique({
    where: { id: campeonatoId },
    include: { times: { include: { time: true } } },
  });
 
  if (!campeonato) throw new Error("Campeonato não encontrado");
  if (campeonato.status !== "RASCUNHO")
    throw new Error("Partidas só podem ser geradas no status RASCUNHO");
 
  const timeIds = campeonato.times.map((ct) => ct.timeId);
  if (timeIds.length < 2)
    throw new Error("É necessário ao menos 2 times para gerar partidas");
 
  await prisma.$transaction(async (tx) => {
    switch (campeonato.tipo) {
      case "PONTOS_CORRIDOS":
        await gerarPontosCorreidos(tx, campeonatoId, timeIds, campeonato.formatoMataMata);
        break;
      case "MATA_MATA":
        await gerarMataMata(tx, campeonatoId, timeIds, campeonato.formatoMataMata);
        break;
      case "MISTO":
        await gerarMisto(
          tx, campeonatoId, timeIds,
          campeonato.classificadosPorGrupo,
          opcoes.numeroDePorGrupos,
          campeonato.formatoMataMata
        );
        break;
    }
 
    // Muda status para EM_ANDAMENTO
    await tx.campeonato.update({
      where: { id: campeonatoId },
      data: { status: "EM_ANDAMENTO" },
    });
  });
}
 
// ══════════════════════════════════════════════════════════════
// PONTOS CORRIDOS — Round Robin
// Algoritmo de círculo fixo (polygon algorithm):
// mantém um time fixo e rotaciona os outros para gerar todos
// os confrontos em N-1 rodadas (N = nº de times, par).
// Para N ímpar, adiciona um "bye" virtual e os times folgarão.
// ══════════════════════════════════════════════════════════════
async function gerarPontosCorreidos(
  tx: Tx,
  campeonatoId: string,
  timeIds: string[],
  formatoMataMata: string // usado para saber se é ida e volta
): Promise<void> {
  const ids = embaralhar([...timeIds]);
  const temBye = ids.length % 2 !== 0;
  if (temBye) ids.push("BYE"); // time virtual para nº ímpar
 
  const n = ids.length;
  const rodadas: Array<Array<[string, string]>> = [];
 
  for (let r = 0; r < n - 1; r++) {
    const jogos: Array<[string, string]> = [];
    for (let i = 0; i < n / 2; i++) {
      const casa = ids[i];
      const fora = ids[n - 1 - i];
      if (!casa || !fora) continue;
      if (casa !== "BYE" && fora !== "BYE") {
        jogos.push([casa, fora]);
      }
    }
    rodadas.push(jogos);
    // Rotaciona todos exceto o primeiro
    ids.splice(1, 0, ids.pop()!);
  }
 
  const dadosPartidas: Prisma.PartidaCreateManyInput[] = [];
 
  for (let r = 0; r < rodadas.length; r++) {
    const rodada = rodadas[r];
if (!rodada) continue;

for (const [casa, fora] of rodada) {
      dadosPartidas.push({
        campeonatoId,
        timeCasaId: casa,
        timeForaId: fora,
        rodada: r + 1,
        jogo: 1,
      });
    }
  }
 
  // IDA E VOLTA: duplica todas as partidas com mandos invertidos
  if (formatoMataMata === "IDA_E_VOLTA") {
    const volta = dadosPartidas.map((p, idx) => ({
      campeonatoId,
      timeCasaId: p.timeForaId!,
      timeForaId: p.timeCasaId!,
      rodada: p.rodada! + rodadas.length,
      jogo: 2,
    }));
    dadosPartidas.push(...volta);
  }
 
  await tx.partida.createMany({ data: dadosPartidas });
}
 
// ══════════════════════════════════════════════════════════════
// MATA-MATA — Chaveamento
// Arredonda para potência de 2 mais próxima (4, 8, 16...).
// Times extras recebem "bye" (passam automaticamente).
// Geração lazy: só cria a fase seguinte após a atual ser concluída.
// Aqui geramos apenas a primeira fase — as próximas são geradas
// pelo avancarFaseMataMata() chamado pelo partidasController.
// ══════════════════════════════════════════════════════════════
export async function gerarMataMata(
  tx: Tx,
  campeonatoId: string,
  timeIds: string[],
  formato: string
): Promise<void> {
  const fase = faseInicial(timeIds.length);
  const ids = embaralhar([...timeIds]);
 
  // Preenche com null (bye) até potência de 2
  const slots = proximaPotencia2(ids.length);
  while (ids.length < slots) ids.push("BYE");
 
  for (let i = 0; i < ids.length; i += 2) {
    const casa = ids[i];
    const fora = ids[i + 1];

    // Se algum é BYE, o outro avança automaticamente (não cria partida)
    if (casa === "BYE" || fora === "BYE") continue;

    const ida = await tx.partida.create({
      data: {
        campeonatoId,
        timeCasaId: casa!,
        timeForaId: fora!,
        faseMataMata: fase,
        jogo: 1,
      },
    });

    // IDA E VOLTA: cria a volta vinculada à ida para o agrupamento funcionar
    if (formato === "IDA_E_VOLTA") {
      await tx.partida.create({
        data: {
          campeonatoId,
          timeCasaId: fora!,
          timeForaId: casa!,
          faseMataMata: fase,
          jogo: 2,
          idaId: ida.id,
        },
      });
    }
  }
}
 
// ── Avança para a próxima fase do mata-mata ───────────────────
// Chamado após TODAS as partidas da fase atual serem concluídas.
export async function avancarFaseMataMata(
  campeonatoId: string,
  faseAtual: FaseMataMata,
  formato: string
): Promise<void> {
  const proxima = proximaFase(faseAtual);
  if (!proxima) {
    // Estamos na final — encerra o campeonato
    await encerrarCampeonato(campeonatoId, faseAtual);
    return;
  }
 
  // Coleta vencedores da fase atual
  const partidas = await prisma.partida.findMany({
    where: { campeonatoId, faseMataMata: faseAtual, status: "CONCLUIDA" },
    orderBy: { criadoEm: "asc" },
  });
 
  // Agrupa partidas de ida e volta
  const confrontos = agruparConfrontos(partidas);
  const vencedores: string[] = [];
 
  for (const confronto of confrontos) {
    vencedores.push(determinarVencedor(confronto, formato));
  }
 
  if (proxima === "TERCEIRO_LUGAR") {
    // Gera disputa pelo 3º lugar (perdedores das semis)
    const perdedores = coletarPerdedores(partidas, vencedores);
    if (perdedores.length === 2) {
      await prisma.$transaction(async (tx) => {
        await tx.partida.create({
          data: {
            campeonatoId,
            timeCasaId: perdedores[0]!,
            timeForaId: perdedores[1]!,
            faseMataMata: "TERCEIRO_LUGAR",
            jogo: 1,
          },
        });
      });
    }
  }
 
  if (vencedores.length < 2) return;

  await prisma.$transaction(async (tx) => {
    await gerarFaseMataMataComTimes(tx, campeonatoId, vencedores, proxima, formato);
  });
}
 
async function gerarFaseMataMataComTimes(
  tx: Tx,
  campeonatoId: string,
  timeIds: string[],
  fase: FaseMataMata,
  formato: string
): Promise<void> {
  for (let i = 0; i < timeIds.length; i += 2) {
    if (i + 1 >= timeIds.length) break;

    const ida = await tx.partida.create({
      data: {
        campeonatoId,
        timeCasaId: timeIds[i]!,
        timeForaId: timeIds[i + 1]!,
        faseMataMata: fase,
        jogo: 1,
      },
    });

    if (formato === "IDA_E_VOLTA") {
      await tx.partida.create({
        data: {
          campeonatoId,
          timeCasaId: timeIds[i + 1]!,
          timeForaId: timeIds[i]!,
          faseMataMata: fase,
          jogo: 2,
          idaId: ida.id,
        },
      });
    }
  }
}
 
// ══════════════════════════════════════════════════════════════
// MISTO — Fase de grupos + mata-mata
// ══════════════════════════════════════════════════════════════
async function gerarMisto(
  tx: Tx,
  campeonatoId: string,
  timeIds: string[],
  classificadosPorGrupo: number,
  numeroDePorGrupos?: number,
  formatoMataMata: string = "JOGO_UNICO"
): Promise<void> {
  const numGrupos = numeroDePorGrupos ?? Math.max(2, Math.floor(Math.sqrt(timeIds.length)));
  const ids = embaralhar([...timeIds]);
 
  // Distribui times nos grupos (serpentina para equilibrar)
  const grupos: string[][] = Array.from({ length: numGrupos }, () => []);
  ids.forEach((id, i) => {
  const grupo = grupos[i % numGrupos];
  if (grupo) {
    grupo.push(id);
  }
});
 
  const letras = "ABCDEFGHIJKLMNOP";
  const gruposCriados: string[] = [];
 
  for (let g = 0; g < numGrupos; g++) {
    const grupo = await tx.grupo.create({
      data: {
        campeonatoId,
        nome: `Grupo ${letras[g]}`,
      },
    });
    gruposCriados.push(grupo.id);
 
    // Associa os times ao grupo
    const grupoAtual = grupos[g];
if (!grupoAtual) continue;

for (const timeId of grupoAtual) {
      await tx.campeonatoTime.update({
        where: { campeonatoId_timeId: { campeonatoId, timeId } },
        data: { grupoId: grupo.id },
      });
    }
 
    // Gera partidas round-robin para o grupo
    await gerarPontosCorreidosGrupo(tx, campeonatoId, grupoAtual, grupo.id);
  }
}
 
async function gerarPontosCorreidosGrupo(
  tx: Tx,
  campeonatoId: string,
  timeIds: string[],
  grupoId: string
): Promise<void> {
  const ids = [...timeIds];
  const temBye = ids.length % 2 !== 0;
  if (temBye) ids.push("BYE");
 
  const n = ids.length;
  const dadosPartidas: Prisma.PartidaCreateManyInput[] = [];
 
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const casa = ids[i];
      const fora = ids[n - 1 - i];
      if (casa !== "BYE" && fora !== "BYE") {
        dadosPartidas.push({
          campeonatoId,
          grupoId,
          timeCasaId: casa!,
          timeForaId: fora!,
          rodada: r + 1,
          jogo: 1,
        });
      }
    }
    ids.splice(1, 0, ids.pop()!);
  }
 
  await tx.partida.createMany({ data: dadosPartidas });
}
 
// Chamado quando a fase de grupos do MISTO termina
export async function gerarKnockoutMisto(campeonatoId: string): Promise<void> {
  const campeonato = await prisma.campeonato.findUnique({
    where: { id: campeonatoId },
    include: { grupos: true },
  });
  if (!campeonato) throw new Error("Campeonato não encontrado");
 
  const { calcularClassificacao } = await import("./classificacaoService.js");
  const classificados: string[] = [];
 
  for (const grupo of campeonato.grupos) {
    const tabela = await calcularClassificacao(campeonatoId, grupo.id);
    const top = tabela.slice(0, campeonato.classificadosPorGrupo).map((l: { timeId: string }) => l.timeId);
    classificados.push(...top);
  }
 
  if (classificados.length < 2) throw new Error("Classificados insuficientes para mata-mata");
 
  await prisma.$transaction(async (tx) => {
    await gerarMataMata(tx, campeonatoId, classificados, campeonato.formatoMataMata);
  });
}
 
// ══════════════════════════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════════════════════════
 
function embaralhar<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));

    const temp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = temp;
  }
  return arr;
}
 
function proximaPotencia2(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}
 
function faseInicial(n: number): FaseMataMata {
  if (n <= 2)  return "FINAL";
  if (n <= 4)  return "SEMI";
  if (n <= 8)  return "QUARTAS";
  return "OITAVAS";
}
 
function proximaFase(fase: FaseMataMata): FaseMataMata | null {
  const mapa: Record<FaseMataMata, FaseMataMata | null> = {
    OITAVAS:        "QUARTAS",
    QUARTAS:        "SEMI",
    SEMI:           "FINAL",
    TERCEIRO_LUGAR: null,
    FINAL:          null,
  };
  return mapa[fase];
}
 
type PartidaSimples = {
  id: string;
  timeCasaId: string;
  timeForaId: string;
  golsCasa: number | null;
  golsFora: number | null;
  jogo: number | null;
  idaId: string | null;
  vencedorId: string | null;
};
 
function agruparConfrontos(partidas: PartidaSimples[]): PartidaSimples[][] {
  const map = new Map<string, PartidaSimples[]>();
  for (const p of partidas) {
    const chave = p.idaId ?? p.id;
    if (!map.has(chave)) map.set(chave, []);
    map.get(chave)!.push(p);
  }
  return [...map.values()];
}
 
function determinarVencedor(confronto: PartidaSimples[], formato: string): string {
  // Desempate explícito tem prioridade sobre os gols: se qualquer partida
  // do confronto registrou um vencedorId, é ele quem avança.
  for (const p of confronto) {
    if (p.vencedorId) return p.vencedorId;
  }

  if (confronto.length === 1) {
    const p = confronto[0];
    if (!p) throw new Error("Confronto inválido");
    const gc = p.golsCasa ?? 0;
    const gf = p.golsFora ?? 0;
    // Sem desempate registrado: decidido no tempo normal pelos gols.
    return gc >= gf ? p.timeCasaId : p.timeForaId;
  }
 
  // Ida e volta: soma de gols nos dois jogos
  let golsTime1 = 0, golsTime2 = 0;
  const time1 = confronto[0]!.timeCasaId;
  const time2 = confronto[0]!.timeForaId;
 
  for (const p of confronto) {
    if (p.timeCasaId === time1) {
      golsTime1 += p.golsCasa ?? 0;
      golsTime2 += p.golsFora ?? 0;
    } else {
      golsTime2 += p.golsCasa ?? 0;
      golsTime1 += p.golsFora ?? 0;
    }
  }
 
  return golsTime1 > golsTime2 ? time1 : time2;
}
 
function coletarPerdedores(partidas: PartidaSimples[], vencedores: string[]): string[] {
  const todos = new Set<string>();
  for (const p of partidas) {
    todos.add(p.timeCasaId);
    todos.add(p.timeForaId);
  }
  return [...todos].filter((id) => !vencedores.includes(id));
}
 
async function encerrarCampeonato(campeonatoId: string, faseFinal: FaseMataMata): Promise<void> {
  const final = await prisma.partida.findFirst({
    where: { campeonatoId, faseMataMata: faseFinal, status: "CONCLUIDA" },
    orderBy: { criadoEm: "desc" },
  });
  if (!final) return;

  // Vencedor explícito (desempate) tem prioridade sobre os gols.
  const campeaoId =
    final.vencedorId ??
    ((final.golsCasa ?? 0) >= (final.golsFora ?? 0)
      ? final.timeCasaId
      : final.timeForaId);
 
  await prisma.campeonato.update({
    where: { id: campeonatoId },
    data: { status: "FINALIZADO", campeaoId },
  });
}