// src/services/campeonatoService.ts
// Lógica de negócio de campeonatos — separada do controller.
 
import { Prisma, PrismaClient } from "@prisma/client";
import  prisma from "../lib/prisma.js"
import { CriterioDesempate, CRITERIOS_PADRAO } from "./criteriosDesempate.js";
import { NotFoundError, BadRequestError } from "../lib/errors.js";
 
type Tx = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends">;
 
// ══════════════════════════════════════════════════════════════
// CRITÉRIOS CONGELADOS
// ══════════════════════════════════════════════════════════════
 
/**
 * Lê os critérios de desempate de um campeonato.
 * Ordem de prioridade:
 *   1. Parâmetro explícito (sobrescreve tudo — usado em overrides pontuais)
 *   2. Campo criteriosDesempate do banco (congelado na criação)
 *   3. CRITERIOS_PADRAO (fallback para campeonatos antigos sem o campo)
 */
export function resolverCriterios(
  criteriosDoBanco: unknown,
  override?: CriterioDesempate[]
): CriterioDesempate[] {
  if (override && override.length > 0) return override;
 
  if (Array.isArray(criteriosDoBanco) && criteriosDoBanco.length > 0) {
    // Valida que os valores do JSON são todos CriterioDesempate válidos
    const validos = Object.values(CriterioDesempate) as string[];
    const criteriosBanco = (criteriosDoBanco as string[]).filter((c) =>
      validos.includes(c)
    ) as CriterioDesempate[];
 
    if (criteriosBanco.length > 0) return criteriosBanco;
  }
 
  return CRITERIOS_PADRAO;
}
 
/**
 * Serializa os critérios para salvar no banco como JSON.
 * Sempre salva CRITERIOS_PADRAO se nenhum for passado — congelando
 * os critérios vigentes no momento da criação.
 */
export function serializarCriterios(
  criterios?: CriterioDesempate[]
): Prisma.InputJsonValue {
  return (criterios ?? CRITERIOS_PADRAO) as unknown as Prisma.InputJsonValue;
}
 
// ══════════════════════════════════════════════════════════════
// STATUS AUTOMÁTICO
// ══════════════════════════════════════════════════════════════
 
/**
 * Reavalia e atualiza o status do campeonato baseado no estado das partidas.
 *
 * Regras:
 *   - RASCUNHO → não há partidas ainda (gerenciado pelo gerarPartidas)
 *   - EM_ANDAMENTO → padrão após gerar partidas
 *   - FINALIZADO → todas as partidas estão CONCLUIDAS ou CANCELADAS
 *                  E o campeão foi definido (via encerrarCampeonato no mata-mata)
 *                  OU campeonato é PONTOS_CORRIDOS/MISTO (não precisa de campeão explícito)
 *
 * Pode ser chamado de qualquer lugar — é idempotente.
 */
export async function atualizarStatusCampeonato(
  campeonatoId: string,
  tx?: Tx
): Promise<void> {
  const db = tx ?? prisma;
 
  const campeonato = await db.campeonato.findUnique({
    where: { id: campeonatoId },
    select: { status: true, tipo: true },
  });
 
  if (!campeonato || campeonato.status === "RASCUNHO") return;
  if (campeonato.status === "FINALIZADO") return; // já encerrado
 
  // Conta partidas ainda pendentes (canceladas não bloqueiam finalização)
  const pendentes = await db.partida.count({
    where: { campeonatoId, status: "PENDENTE" },
  });
 
  if (pendentes > 0) return; // ainda há jogos a disputar
 
  // Verifica se há pelo menos uma partida concluída (evita encerrar campeonato vazio)
  const concluidas = await db.partida.count({
    where: { campeonatoId, status: "CONCLUIDA" },
  });
 
  if (concluidas === 0) return;
 
  // Para PONTOS_CORRIDOS e MISTO: define o campeão como o líder da tabela
  if (campeonato.tipo !== "MATA_MATA") {
    const lider = await db.campeonatoTime.findFirst({
      where: { campeonatoId, grupoId: null },
      orderBy: [
        { pontos: "desc" },
        { saldoGols: "desc" },
        { golsPro: "desc" },
      ],
    });
 
    await db.campeonato.update({
      where: { id: campeonatoId },
      data: {
        status: "FINALIZADO",
        ...(lider ? { campeaoId: lider.timeId } : {}),
      },
    });
    return;
  }
 
  // Para MATA_MATA: o campeão já foi definido por encerrarCampeonato()
  // Só atualiza o status se o campeão já estiver preenchido
  const camp = await db.campeonato.findUnique({
    where: { id: campeonatoId },
    select: { campeaoId: true },
  });
 
  if (camp?.campeaoId) {
    await db.campeonato.update({
      where: { id: campeonatoId },
      data: { status: "FINALIZADO" },
    });
  }
}
 
// ══════════════════════════════════════════════════════════════
// VALIDAÇÕES DE INTEGRIDADE
// ══════════════════════════════════════════════════════════════
 
/**
 * Valida se um resultado pode ser registrado nessa partida.
 * Lança AppError com mensagem clara em caso de violação.
 */
export function validarRegistroResultado(partida: {
  id: string;
  status: string;
  timeCasaId: string;
  timeForaId: string;
}): void {
  if (partida.timeCasaId === partida.timeForaId) {
    throw new BadRequestError(
      "Time da casa e time visitante não podem ser o mesmo",
      "SAME_TEAM"
    );
  }
 
  if (partida.status === "CANCELADA") {
    throw new BadRequestError(
      "Não é possível registrar resultado em partida cancelada",
      "PARTIDA_CANCELADA"
    );
  }
}
 
/**
 * Impede criação de partida duplicada (mesmo confronto, mesma fase/rodada).
 * Deve ser chamada antes de criar partidas manualmente.
 */
export async function validarPartidaDuplicada(
  campeonatoId: string,
  timeCasaId: string,
  timeForaId: string,
  rodada?: number | null,
  faseMataMata?: string | null,
  tx?: Tx
): Promise<void> {
  if (timeCasaId === timeForaId) {
    throw new BadRequestError(
      "Time da casa e time visitante não podem ser o mesmo",
      "SAME_TEAM"
    );
  }
 
  const db = tx ?? prisma;
 
  const existente = await db.partida.findFirst({
    where: {
      campeonatoId,
      timeCasaId,
      timeForaId,
      ...(rodada        ? { rodada }        : {}),
      ...(faseMataMata  ? { faseMataMata: faseMataMata as any } : {}),
    },
  });
 
  if (existente) {
    throw new ConflictError(
      `Partida duplicada: esses times já se enfrentam nessa fase/rodada (id: ${existente.id})`
    );
  }
}
 
// Import local para evitar circular — ConflictError precisa estar disponível
import { ConflictError } from "../lib/errors.js";