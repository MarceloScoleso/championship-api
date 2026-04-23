// src/services/authorizationService.ts
// Helpers de autorização multi-tenant.
//
// REGRA DE OURO: sempre retornar 404 (não 403) quando um recurso
// não pertence ao usuário — evita enumeração de IDs.
// Um atacante não consegue distinguir "não existe" de "não é seu".
 
import  prisma  from "../lib/prisma.js";
import { NotFoundError, BadRequestError } from "../lib/errors.js";
import type { RoleCampeonato } from "@prisma/client";
 
// ══════════════════════════════════════════════════════════════
// OWNERSHIP — ISOLAMENTO TENANT
// ══════════════════════════════════════════════════════════════
 
/**
 * Verifica se o campeonato existe E pertence ao usuário.
 * Retorna o campeonato para reaproveitamento (evita query dupla no caller).
 *
 * Lança NotFoundError (404) em ambos os casos:
 *   - campeonato não existe
 *   - campeonato pertence a outro usuário
 */
export async function assertCampeonatoOwnership(
  campeonatoId: string,
  userId: string
): Promise<{ id: string; userId: string; status: string; tipo: string }> {
  const campeonato = await prisma.campeonato.findUnique({
    where: { id: campeonatoId },
    select: { id: true, userId: true, status: true, tipo: true },
  });
 
  // 404 mesmo se existir mas for de outro usuário — sem vazar info
  if (!campeonato || campeonato.userId !== userId) {
    throw new NotFoundError("Campeonato", campeonatoId);
  }
 
  return campeonato;
}
 
// ══════════════════════════════════════════════════════════════
// PERMISSÃO — ROLES
// ══════════════════════════════════════════════════════════════
 
/**
 * Verifica se o usuário tem uma das roles requeridas no campeonato.
 *
 * Também retorna 404 se o campeonato não existir — mesmo comportamento
 * do assertCampeonatoOwnership para consistência.
 *
 * Uso:
 *   // Qualquer membro pode ler
 *   await assertPermissao(id, userId, ["OWNER", "ADMIN", "VIEWER"])
 *
 *   // Só OWNER e ADMIN podem editar
 *   await assertPermissao(id, userId, ["OWNER", "ADMIN"])
 *
 *   // Só OWNER pode deletar
 *   await assertPermissao(id, userId, ["OWNER"])
 */
export async function assertPermissao(
  campeonatoId: string,
  userId: string,
  rolesPermitidas: RoleCampeonato[]
): Promise<void> {
  const acesso = await prisma.campeonatoUser.findUnique({
    where: { userId_campeonatoId: { userId, campeonatoId } },
    select: { role: true },
  });
 
  // Sem acesso registrado = 404 (não 403)
  if (!acesso || !rolesPermitidas.includes(acesso.role)) {
    throw new NotFoundError("Campeonato", campeonatoId);
  }
}
 
// ══════════════════════════════════════════════════════════════
// HELPER: registrar acesso ao criar campeonato
// ══════════════════════════════════════════════════════════════
 
/**
 * Cria o registro OWNER para o criador do campeonato.
 * Deve ser chamado dentro da mesma transaction da criação.
 */
export async function registrarOwner(
  campeonatoId: string,
  userId: string,
  tx?: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]
): Promise<void> {
  const db = tx ?? prisma;
  await (db as typeof prisma).campeonatoUser.create({
    data: {
      userId,
      campeonatoId,
      role: "OWNER",
    },
  });
}
 
// ══════════════════════════════════════════════════════════════
// HELPER: verificar acesso a partida via campeonato
// As partidas não têm userId direto — acesso é verificado pelo campeonato dono.
// ══════════════════════════════════════════════════════════════
 
/**
 * Verifica se o usuário tem acesso à partida (via campeonato).
 * Retorna a partida com campeonatoId para reaproveitamento.
 */
export async function assertPartidaAcesso(
  partidaId: string,
  userId: string,
  rolesPermitidas: RoleCampeonato[] = ["OWNER", "ADMIN", "VIEWER"]
): Promise<{ id: string; campeonatoId: string }> {
  const partida = await prisma.partida.findUnique({
    where: { id: partidaId },
    select: { id: true, campeonatoId: true },
  });
 
  if (!partida) throw new NotFoundError("Partida", partidaId);
 
  // Verifica acesso ao campeonato — usa roles para controle fino
  await assertPermissao(partida.campeonatoId, userId, rolesPermitidas);
 
  return partida;
}
 