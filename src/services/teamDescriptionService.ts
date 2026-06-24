// src/services/teamDescriptionService.ts
// Descrição "engraçada" da carreira de um time, gerada por IA (Gemini Flash,
// free tier) e CACHEADA no banco.
//
// Estratégia de cache:
//   - Calculamos um hash determinístico do estado relevante (números de carreira).
//   - Se o hash bate com `time.descricaoIAHash` e já existe `descricaoIA`,
//     servimos o texto cacheado SEM chamar a IA.
//   - Se mudou (ou nunca foi gerado) e há GEMINI_API_KEY, chamamos a Gemini via
//     REST. Em sucesso, persistimos texto + fonte + hash + timestamp.
//
// Tolerante a falha: qualquer erro (sem chave, timeout, HTTP != 200, parse)
// NÃO quebra o endpoint — retornamos `texto: null` e o app cai no template local.

import crypto from "node:crypto";
import prisma from "../lib/prisma.js";
import { logger } from "../lib/logger.js";

// Estado relevante para a descrição. A ordem das chaves aqui é a ordem usada no
// hash e no JSON enviado à IA — mantenha estável para o cache funcionar.
export interface DescricaoEstado {
  nome: string;
  jogos: number;
  vitorias: number;
  empates: number;
  derrotas: number;
  golsPro: number;
  golsContra: number;
  titulos: number;
  vices: number;
  maiorSeqVitorias: number;
  maiorSeqInvicto: number;
  jogosSemSofrer: number;
}

export interface DescricaoResultado {
  texto: string | null;
  fonte: "ia" | "template" | null;
  atualizadoEm: string | null; // ISO
}

// Subconjunto do model Time que precisamos para decidir cache/regeneração.
interface TimeCacheFields {
  id: string;
  descricaoIA: string | null;
  descricaoIAFonte: string | null;
  descricaoIAHash: string | null;
  descricaoIAEm: Date | null;
}

const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent";
const GEMINI_TIMEOUT_MS = 6_000;
const MAX_CHARS = 240;

// ══════════════════════════════════════════════════════════════
// HASH DETERMINÍSTICO
// JSON estável (ordem fixa das chaves) → sha256. Igual entrada, igual hash.
// ══════════════════════════════════════════════════════════════
export function hashEstado(estado: DescricaoEstado): string {
  // Reconstrói o objeto numa ordem de chaves fixa para um JSON canônico.
  const canonico = JSON.stringify([
    estado.nome,
    estado.jogos,
    estado.vitorias,
    estado.empates,
    estado.derrotas,
    estado.golsPro,
    estado.golsContra,
    estado.titulos,
    estado.vices,
    estado.maiorSeqVitorias,
    estado.maiorSeqInvicto,
    estado.jogosSemSofrer,
  ]);
  return crypto.createHash("sha256").update(canonico).digest("hex");
}

// ══════════════════════════════════════════════════════════════
// ENTRY POINT
// ══════════════════════════════════════════════════════════════
export async function obterDescricaoIA(
  time: TimeCacheFields,
  estado: DescricaoEstado
): Promise<DescricaoResultado> {
  const hash = hashEstado(estado);

  // 1. Cache válido (hash bate e texto existe) → devolve cacheado sem chamar a IA.
  if (time.descricaoIAHash === hash && time.descricaoIA) {
    return {
      texto: time.descricaoIA,
      fonte: (time.descricaoIAFonte as "ia" | "template" | null) ?? "ia",
      atualizadoEm: time.descricaoIAEm ? time.descricaoIAEm.toISOString() : null,
    };
  }

  // 2. Time sem jogos: não há o que narrar — não gasta cota da IA.
  if (estado.jogos === 0) {
    return { texto: null, fonte: null, atualizadoEm: null };
  }

  // 3. Sem chave configurada → app usa template local.
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return { texto: null, fonte: null, atualizadoEm: null };
  }

  // 4. Gera via Gemini (tolerante a falha).
  try {
    const texto = await gerarViaGemini(estado, apiKey);
    if (!texto) return { texto: null, fonte: null, atualizadoEm: null };

    const agora = new Date();
    // Persiste o cache. Best-effort: se a escrita falhar, ainda devolvemos o texto.
    try {
      await prisma.time.update({
        where: { id: time.id },
        data: {
          descricaoIA: texto,
          descricaoIAFonte: "ia",
          descricaoIAHash: hash,
          descricaoIAEm: agora,
        },
      });
    } catch (err) {
      logger.warn("Falha ao cachear descrição IA do time", {
        timeId: time.id,
        motivo: err instanceof Error ? err.message : String(err),
      });
    }

    return { texto, fonte: "ia", atualizadoEm: agora.toISOString() };
  } catch (err) {
    logger.warn("Geração de descrição IA falhou — usando fallback nulo", {
      timeId: time.id,
      motivo: err instanceof Error ? err.message : String(err),
    });
    return { texto: null, fonte: null, atualizadoEm: null };
  }
}

// ══════════════════════════════════════════════════════════════
// CHAMADA À GEMINI (REST + fetch + timeout curto)
// ══════════════════════════════════════════════════════════════
async function gerarViaGemini(estado: DescricaoEstado, apiKey: string): Promise<string | null> {
  const prompt =
    "Você é um narrador esportivo brasileiro bem-humorado. Escreva uma descrição " +
    "curta e engraçada (1 a 2 frases, no máximo 240 caracteres, em pt-BR, sem emojis, " +
    "sem aspas) para o time abaixo, no clima de zoeira de futebol entre amigos — leve, " +
    "sem ofensa pesada. Baseie-se SOMENTE nestes números de carreira e cite os mais " +
    "marcantes. Dados: " +
    JSON.stringify({
      nome: estado.nome,
      jogos: estado.jogos,
      vitorias: estado.vitorias,
      empates: estado.empates,
      derrotas: estado.derrotas,
      golsPro: estado.golsPro,
      golsContra: estado.golsContra,
      titulos: estado.titulos,
      vices: estado.vices,
      maiorSequenciaVitorias: estado.maiorSeqVitorias,
      maiorSequenciaInvicto: estado.maiorSeqInvicto,
      jogosSemSofrerGol: estado.jogosSemSofrer,
    });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const resp = await fetch(`${GEMINI_URL}?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.9, maxOutputTokens: 120 },
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      throw new Error(`Gemini respondeu HTTP ${resp.status}`);
    }

    const json = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const bruto = json.candidates?.[0]?.content?.parts?.[0]?.text;
    return sanitizar(bruto);
  } finally {
    clearTimeout(timer);
  }
}

// Limpa o texto da IA: tira espaços, aspas externas e quebras; corta no limite.
function sanitizar(texto: string | undefined | null): string | null {
  if (!texto) return null;
  let t = texto.replace(/\s+/g, " ").trim();
  // Remove aspas envolventes que a IA às vezes insiste em colocar.
  t = t.replace(/^["'“”']+|["'“”']+$/g, "").trim();
  if (!t) return null;
  if (t.length > MAX_CHARS) t = t.slice(0, MAX_CHARS).trim();
  return t;
}
