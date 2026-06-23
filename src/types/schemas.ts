// src/types/schemas.ts
// Schemas Zod v2 — validação + tipos TypeScript para todos os recursos.
 
import { z } from "zod";
 
// ── Helpers ───────────────────────────────────────────────────────────────
const uuid = z.string().uuid("Deve ser um UUID válido");
const uuidArray = z.array(uuid).min(1, "Forneça ao menos 1 ID");
 
// ══════════════════════════════════════════════════════════════
// ENUMS (espelham os enums do Prisma)
// ══════════════════════════════════════════════════════════════
export const TipoCampeonatoEnum = z.enum([
  "PONTOS_CORRIDOS",
  "MATA_MATA",
  "MISTO",
]);
 
export const FormatoMataMataEnum = z.enum([
  "JOGO_UNICO", "IDA_E_VOLTA",
]
);
 
// ══════════════════════════════════════════════════════════════
// SCHEMAS: Time
// ══════════════════════════════════════════════════════════════
export const criarTimeSchema = z.object({
  nome: z.string().min(1, "Nome é obrigatório")
    .min(2, "Mínimo 2 caracteres").max(100).trim(),
  foto: z.string().url("Deve ser uma URL válida").optional().or(z.literal("")),
});
export type CriarTimeInput = z.infer<typeof criarTimeSchema>;
 
export const atualizarTimeSchema = criarTimeSchema.partial();
export type AtualizarTimeInput = z.infer<typeof atualizarTimeSchema>;
 
// ══════════════════════════════════════════════════════════════
// SCHEMAS: Campeonato
// ══════════════════════════════════════════════════════════════
export const criarCampeonatoSchema = z.object({
  nome: z.string().min(1, "Nome é obrigatório")
    .min(2).max(150).trim(),
  tipo: TipoCampeonatoEnum,
  formatoMataMata: FormatoMataMataEnum.optional().default("JOGO_UNICO"),
  // Quantos times de cada grupo avançam no MISTO
  classificadosPorGrupo: z.number().int().min(1).max(8).optional().default(2),
  timeIds: z.array(uuid).optional().default([]),
  // Modo resenha (motor de odds / card compartilhável). Só pode ser ligado aqui,
  // na criação — é imutável depois. Exige cargo global BETA/ADMIN (checado no controller).
  modoResenha: z.boolean().optional().default(false),
});
export type CriarCampeonatoInput = z.infer<typeof criarCampeonatoSchema>;
 
// ══════════════════════════════════════════════════════════════
// SCHEMAS: Geração de partidas
// Chamado após inscrever os times, para "abrir" o campeonato
// ══════════════════════════════════════════════════════════════
export const gerarPartidasSchema = z.object({
  // Apenas para MISTO: define quantos grupos (2, 4, 8...)
  // Padrão: raiz quadrada do nº de times, arredondada
  numeroDePorGrupos: z.number().int().min(2).max(16).optional(),
});
export type GerarPartidasInput = z.infer<typeof gerarPartidasSchema>;
 
// ══════════════════════════════════════════════════════════════
// SCHEMAS: Estatísticas de partida
// ══════════════════════════════════════════════════════════════
const estatisticasSchema = z.object({
  chutesTotais:    z.number().int().min(0).optional(),
  chutesNoGol:     z.number().int().min(0).optional(),
  posseBola:       z.number().min(0).max(100).optional(), // %
  faltas:          z.number().int().min(0).optional(),
  escanteios:      z.number().int().min(0).optional(),
  cartoesAmarelos: z.number().int().min(0).optional(),
  cartoesVermelhos:z.number().int().min(0).optional(),
  defesasGoleiro:  z.number().int().min(0).optional(),
  passesCompletos: z.number().int().min(0).optional(),
  impedimentos:    z.number().int().min(0).optional(),
}).optional();
 
// ══════════════════════════════════════════════════════════════
// SCHEMAS: Registro de resultado de partida
// ══════════════════════════════════════════════════════════════
// Desempate de mata-mata: vencedor explícito quando o tempo normal empata.
// A checagem de vencedorId pertencer à partida fica no service (tem os timeIds).
const desempateSchema = z.object({
  tipo: z.enum(["PRORROGACAO", "GOL_DE_OURO", "PENALTIS", "DECISAO_MANUAL"]),
  vencedorId: z.string().uuid(),
  golsCasaProrrogacao: z.number().int().min(0).optional(),
  golsForaProrrogacao: z.number().int().min(0).optional(),
  penaltisCasa: z.number().int().min(0).optional(),
  penaltisFora: z.number().int().min(0).optional(),
}).refine(
  // PENALTIS exige placar dos pênaltis e que alguém tenha vencido (diferentes).
  (d) => {
    if (d.tipo !== "PENALTIS") return true;
    return (
      d.penaltisCasa !== undefined &&
      d.penaltisFora !== undefined &&
      d.penaltisCasa !== d.penaltisFora
    );
  },
  { message: "Pênaltis exige placar de casa e fora diferentes (alguém precisa vencer)" }
);

export const registrarResultadoSchema = z.object({
  golsCasa: z.number().int().min(0, "Gols não podem ser negativos"),
  golsFora: z.number().int().min(0, "Gols não podem ser negativos"),
  dataRealizacao: z.coerce.date().optional(),

  permitirEdicao: z.boolean().optional(), // 👈 ADICIONAR AQUI

  estatisticasCasa: estatisticasSchema,
  estatisticasFora: estatisticasSchema,

  desempate: desempateSchema.optional(),
}).refine(
  // Valida que a soma de posse de bola (se ambas informadas) seja ~100%
  (data) => {
    const possCasa = data.estatisticasCasa?.posseBola;
    const possFora = data.estatisticasFora?.posseBola;
    if (possCasa !== undefined && possFora !== undefined) {
      return Math.abs(possCasa + possFora - 100) <= 1; // tolerância de 1%
    }
    return true;
  },
  { message: "A soma da posse de bola dos dois times deve ser ~100%" }
);
export type RegistrarResultadoInput = z.infer<typeof registrarResultadoSchema>;
 
// ══════════════════════════════════════════════════════════════
// SCHEMAS: Inscrição de times em campeonato
// ══════════════════════════════════════════════════════════════
export const inscreverTimesSchema = z.object({
  timeIds: uuidArray,
});
export type InscreverTimesInput = z.infer<typeof inscreverTimesSchema>;

// ══════════════════════════════════════════════════════════════
// SCHEMAS: User
// ══════════════════════════════════════════════════════════════
export const atualizarFotoPerfilSchema = z.object({
  fotoPerfil: z.string().url("Deve ser uma URL válida").nullable(),
});
export type AtualizarFotoPerfilInput = z.infer<typeof atualizarFotoPerfilSchema>;

// ══════════════════════════════════════════════════════════════
// SCHEMAS: Convite de membro a campeonato
// ══════════════════════════════════════════════════════════════
export const convidarMembroSchema = z.object({
  email: z.string().email("Email inválido").toLowerCase().trim(),
  role:  z.enum(["ADMIN", "VIEWER"]),
});
export type ConvidarMembroInput = z.infer<typeof convidarMembroSchema>;

// ══════════════════════════════════════════════════════════════
// SCHEMAS: Atualização de campeonato (PATCH)
// ══════════════════════════════════════════════════════════════
export const atualizarCampeonatoSchema = z.object({
  nome:      z.string().min(2).max(150).trim().optional(),
  temporada: z.string().min(1).max(32).trim().nullable().optional(),
}).refine((o) => Object.keys(o).length > 0, { message: "Informe ao menos um campo para atualizar" });
export type AtualizarCampeonatoInput = z.infer<typeof atualizarCampeonatoSchema>;

// ══════════════════════════════════════════════════════════════
// SCHEMAS: Query params compartilhados (paginação + datas)
// ══════════════════════════════════════════════════════════════
const dataISO = z.preprocess(
  (v) => (typeof v === "string" && v.length > 0 ? v : undefined),
  z.coerce.date().optional()
);

const intFromQuery = (min: number, max: number, def?: number) =>
  z.preprocess(
    (v) => (v === undefined || v === "" ? undefined : Number(v)),
    z.number().int().min(min).max(max).optional()
  ).transform((v) => (v === undefined ? def : v));

// ══════════════════════════════════════════════════════════════
// SCHEMAS: Odds (motor de probabilidades — não é aposta)
// ══════════════════════════════════════════════════════════════
export const oddsQuerySchema = z.object({
  // Filtra os confrontos por rodada (omitido = todas as rodadas pendentes)
  rodada: z.preprocess(
    (v) => (v === undefined || v === "" ? undefined : Number(v)),
    z.number().int().min(1).max(999).optional()
  ),
});
export type OddsQuery = z.infer<typeof oddsQuerySchema>;

export const listarPartidasQuerySchema = z.object({
  status:       z.enum(["PENDENTE", "CONCLUIDA", "CANCELADA"]).optional(),
  fase:         z.enum(["OITAVAS", "QUARTAS", "SEMI", "TERCEIRO_LUGAR", "FINAL"]).optional(),
  grupoId:      z.string().uuid().optional(),
  rodada:       intFromQuery(1, 999),
  limit:        intFromQuery(1, 200, 50),
  offset:       intFromQuery(0, 1_000_000, 0),
  since:        dataISO,
  until:        dataISO,
  sort:         z.enum(["dataRealizacao", "rodada", "criadoEm"]).optional().default("criadoEm"),
  order:        z.enum(["asc", "desc"]).optional().default("asc"),
  campeonatoIds: z.preprocess(
    (v) => (typeof v === "string" ? v.split(",").map((x) => x.trim()).filter(Boolean) : v),
    z.array(z.string().uuid()).optional()
  ),
  temporada:    z.string().optional(),
});
export type ListarPartidasQuery = z.infer<typeof listarPartidasQuerySchema>;