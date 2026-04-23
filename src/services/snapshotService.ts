// src/services/snapshotService.ts
// Cache de classificação usando ClassificacaoSnapshot.
//
// ESTRATÉGIA: cache write-through + invalidação por evento.
//   - Ao calcular: salva snapshot (upsert)
//   - Ao registrar/editar/remover resultado: invalida snapshot
//   - calcularClassificacao retorna snapshot válido se disponível
//
// Por que não Redis?
//   Para um SaaS de campeonatos entre amigos, o custo de infra do Redis
//   supera o benefício. O snapshot em PostgreSQL já resolve 95% dos casos.
//   Se o produto crescer, a interface snapshotService.ts é o único ponto
//   a trocar — os consumers não mudam.
 
import  prisma  from "../lib/prisma.js";
import type { LinhaClassificacao } from "./classificacaoService.js";
 
// Chave canônica: grupoId vazio = classificação geral (ver schema)
const GRUPO_GERAL = "";
 
// ══════════════════════════════════════════════════════════════
// LEITURA
// ══════════════════════════════════════════════════════════════
 
/**
 * Retorna o snapshot em cache, ou null se não existir.
 * O campo `dados` é Json no Prisma — fazemos cast seguro aqui.
 */
export async function lerSnapshot(
  campeonatoId: string,
  grupoId?: string
): Promise<LinhaClassificacao[] | null> {
  const chaveGrupo = grupoId ?? GRUPO_GERAL;
 
  const snapshot = await prisma.classificacaoSnapshot.findUnique({
    where: { campeonatoId_grupoId: { campeonatoId, grupoId: chaveGrupo } },
  });
 
  if (!snapshot) return null;
 
  return snapshot.dados as unknown as LinhaClassificacao[];
}
 
// ══════════════════════════════════════════════════════════════
// ESCRITA
// ══════════════════════════════════════════════════════════════
 
/**
 * Salva ou atualiza o snapshot.
 * Upsert garante que só existe 1 registro por (campeonatoId, grupoId).
 */
export async function salvarSnapshot(
  campeonatoId: string,
  classificacao: LinhaClassificacao[],
  grupoId?: string
): Promise<void> {
  const chaveGrupo = grupoId ?? GRUPO_GERAL;
 
  await prisma.classificacaoSnapshot.upsert({
    where: { campeonatoId_grupoId: { campeonatoId, grupoId: chaveGrupo } },
    create: {
      campeonatoId,
      grupoId: chaveGrupo,
      dados: classificacao as any,
    },
    update: {
      dados: classificacao as any,
    },
  });
}
 
// ══════════════════════════════════════════════════════════════
// INVALIDAÇÃO
// ══════════════════════════════════════════════════════════════
 
/**
 * Invalida o(s) snapshot(s) de um campeonato.
 * Chamado sempre que um resultado é registrado, editado ou removido.
 *
 * Se grupoId for passado, invalida apenas aquele grupo.
 * Caso contrário, invalida TODOS os snapshots do campeonato
 * (garante consistência na classificação geral do MISTO).
 */
export async function invalidarSnapshot(
  campeonatoId: string,
  grupoId?: string
): Promise<void> {
  if (grupoId) {
    // Invalida o grupo específico E a classificação geral
    await prisma.classificacaoSnapshot.deleteMany({
      where: {
        campeonatoId,
        grupoId: { in: [grupoId, GRUPO_GERAL] },
      },
    });
  } else {
    // Invalida tudo do campeonato
    await prisma.classificacaoSnapshot.deleteMany({
      where: { campeonatoId },
    });
  }
}