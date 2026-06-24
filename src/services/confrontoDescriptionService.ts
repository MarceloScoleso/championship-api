// src/services/confrontoDescriptionService.ts
// Descrição "engraçada" de um confronto direto (head-to-head) entre dois times,
// gerada por IA (Groq — llama-3.3-70b-versatile, free tier) e CACHEADA POR PAR.
//
// Espelha teamDescriptionService, mas a unidade de cache é o PAR de times,
// canonizado por id (timeMenorId < timeMaiorId). Assim o estado é simétrico e o
// MESMO texto serve as duas perspectivas (/times/A/confronto/B e /times/B/confronto/A).
//
// Estratégia de cache:
//   - Hash determinístico do estado simétrico do retrospecto (nomes ordenados por
//     id, jogos, vitórias de cada lado, empates, gols, goleadas).
//   - Hash bate + texto existe → serve cacheado sem chamar a IA.
//   - Cooldown de falha: ao falhar, grava hash + timestamp (texto null); não retenta
//     o mesmo estado por 6h, evitando tempestade de retries.
//
// Tolerante a falha: sem chave / timeout / HTTP != 200 / parse → `texto: null`
// (o app cai no template local).

import crypto from "node:crypto";
import prisma from "../lib/prisma.js";
import { logger } from "../lib/logger.js";

export interface GoleadaConfronto {
  golsPro: number;
  golsContra: number;
}

// Um lado do confronto (perspectiva própria de cada time).
export interface LadoConfronto {
  id: string;
  nome: string;
  vitorias: number;
  gols: number;
  maiorGoleada: GoleadaConfronto | null;
}

export interface ConfrontoEstado {
  ladoA: LadoConfronto;
  ladoB: LadoConfronto;
  jogos: number;
  empates: number;
}

export interface DescricaoResultado {
  texto: string | null;
  fonte: "ia" | "template" | null;
  atualizadoEm: string | null; // ISO
}

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile"; // alternativa leve: "llama-3.1-8b-instant"
const GROQ_TIMEOUT_MS = 6_000;
const MAX_CHARS = 240;
const COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6h
// Versão do prompt: entra no hash para invalidar o cache quando o estilo muda.
const PROMPT_VERSION = "v1-confronto";

// Estado canônico: ordena os dois lados por id (menor primeiro) para que o hash e
// o prompt sejam idênticos independente de qual perspectiva chamou.
interface Canonico {
  timeMenorId: string;
  timeMaiorId: string;
  nomeMenor: string;
  nomeMaior: string;
  jogos: number;
  empates: number;
  vitoriasMenor: number;
  vitoriasMaior: number;
  golsMenor: number;
  golsMaior: number;
  goleadaMenor: GoleadaConfronto | null;
  goleadaMaior: GoleadaConfronto | null;
}

function canonizar(estado: ConfrontoEstado): Canonico {
  const aEhMenor = estado.ladoA.id < estado.ladoB.id;
  const menor = aEhMenor ? estado.ladoA : estado.ladoB;
  const maior = aEhMenor ? estado.ladoB : estado.ladoA;
  return {
    timeMenorId: menor.id,
    timeMaiorId: maior.id,
    nomeMenor: menor.nome,
    nomeMaior: maior.nome,
    jogos: estado.jogos,
    empates: estado.empates,
    vitoriasMenor: menor.vitorias,
    vitoriasMaior: maior.vitorias,
    golsMenor: menor.gols,
    golsMaior: maior.gols,
    goleadaMenor: menor.maiorGoleada,
    goleadaMaior: maior.maiorGoleada,
  };
}

// ══════════════════════════════════════════════════════════════
// HASH DETERMINÍSTICO (simétrico)
// ══════════════════════════════════════════════════════════════
function hashCanonico(c: Canonico): string {
  const tupla = (g: GoleadaConfronto | null) => (g ? [g.golsPro, g.golsContra] : null);
  const canonico = JSON.stringify([
    PROMPT_VERSION,
    c.nomeMenor,
    c.nomeMaior,
    c.jogos,
    c.vitoriasMenor,
    c.vitoriasMaior,
    c.empates,
    c.golsMenor,
    c.golsMaior,
    tupla(c.goleadaMenor),
    tupla(c.goleadaMaior),
  ]);
  return crypto.createHash("sha256").update(canonico).digest("hex");
}

// ══════════════════════════════════════════════════════════════
// ENTRY POINT
// ══════════════════════════════════════════════════════════════
export async function obterDescricaoConfronto(estado: ConfrontoEstado): Promise<DescricaoResultado> {
  const c = canonizar(estado);
  const hash = hashCanonico(c);
  const chave = { timeMenorId_timeMaiorId: { timeMenorId: c.timeMenorId, timeMaiorId: c.timeMaiorId } };

  const reg = await prisma.confrontoDescricao.findUnique({ where: chave });

  // 1. Cache válido (hash bate e texto existe) → devolve cacheado sem chamar a IA.
  if (reg && reg.hash === hash && reg.texto) {
    return {
      texto: reg.texto,
      fonte: (reg.fonte as "ia" | "template" | null) ?? "ia",
      atualizadoEm: reg.atualizadoEm.toISOString(),
    };
  }

  // 2. Sem jogos entre os dois: nada a narrar — não gasta cota da IA.
  if (c.jogos === 0) {
    return { texto: null, fonte: null, atualizadoEm: null };
  }

  // 3. Cooldown de falha: mesmo hash, sem texto e falhou há menos de 6h → não retenta.
  if (
    reg && reg.hash === hash && !reg.texto &&
    Date.now() - reg.atualizadoEm.getTime() < COOLDOWN_MS
  ) {
    return { texto: null, fonte: null, atualizadoEm: null };
  }

  // 4. Sem chave configurada → app usa template local.
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    return { texto: null, fonte: null, atualizadoEm: null };
  }

  // 5. Gera via Groq (tolerante a falha).
  try {
    const texto = await gerarViaGroq(c, apiKey);
    if (!texto) {
      await persistir(c, hash, null, null);
      return { texto: null, fonte: null, atualizadoEm: null };
    }
    const agora = await persistir(c, hash, texto, "ia");
    return { texto, fonte: "ia", atualizadoEm: agora };
  } catch (err) {
    logger.warn("Geração de descrição IA do confronto falhou — fallback nulo", {
      par: `${c.timeMenorId}/${c.timeMaiorId}`,
      motivo: err instanceof Error ? err.message : String(err),
    });
    await persistir(c, hash, null, null);
    return { texto: null, fonte: null, atualizadoEm: null };
  }
}

// Upsert do cache do par. Best-effort: erro de escrita não propaga. Retorna o ISO
// do timestamp gravado (para a resposta).
async function persistir(
  c: Canonico,
  hash: string,
  texto: string | null,
  fonte: "ia" | null
): Promise<string> {
  const agora = new Date();
  try {
    await prisma.confrontoDescricao.upsert({
      where: { timeMenorId_timeMaiorId: { timeMenorId: c.timeMenorId, timeMaiorId: c.timeMaiorId } },
      create: { timeMenorId: c.timeMenorId, timeMaiorId: c.timeMaiorId, texto, fonte, hash, atualizadoEm: agora },
      update: { texto, fonte, hash, atualizadoEm: agora },
    });
  } catch (err) {
    logger.warn("Falha ao cachear descrição IA do confronto", {
      par: `${c.timeMenorId}/${c.timeMaiorId}`,
      motivo: err instanceof Error ? err.message : String(err),
    });
  }
  return agora.toISOString();
}

// ══════════════════════════════════════════════════════════════
// CHAMADA À GROQ (chat/completions estilo OpenAI + fetch + timeout curto)
// ══════════════════════════════════════════════════════════════
async function gerarViaGroq(c: Canonico, apiKey: string): Promise<string | null> {
  const system =
    "Você é o zoeiro oficial do grupo de futebol no WhatsApp e escreve com humor de Twitter/X " +
    "esportivo brasileiro: criativo, ágil e engraçado, com gíria atual e referência de meme quando " +
    "encaixa. Escreva uma descrição CURTA e ENGRAÇADA do CONFRONTO DIRETO entre os dois times, " +
    "baseada SOMENTE nos números do retrospecto. Foque em quem é freguês de quem, domínio ou " +
    "equilíbrio.\n\n" +
    "Regras: 1–2 frases, máx 240 caracteres, pt-BR, sem emojis/aspas/hashtags. CITE OS DOIS NOMES. " +
    "Cite os números marcantes (vitórias de cada lado, empates, goleadas). No MÁXIMO uma gíria/meme " +
    "por texto, só se encaixar natural. Sem ofensa pesada/preconceito. Responda só com a descrição.\n\n" +
    "Gírias/memes possíveis (sem forçar): freguês, fregueses, dono do confronto, leva de lavada, " +
    "amassa, tankar, zebra, aura negativa, joga muito, GOAT, é nóis, chocante, pipoca.\n\n" +
    "Exemplos de TOM (não copiar):\n" +
    "- \"Em 6 duelos, o Leões venceu 5 e fez o Galo de freguês oficial. Confronto que já vale 3 pontos antes de começar.\"\n" +
    "- \"5 jogos, 5 empates: Tigres e Furacão se conhecem demais. Esse clássico é mais travado que fila de banco.\"\n" +
    "- \"O Real amassou o Vila 7 a 1 e nunca mais soltou: domínio que vira aura negativa pro adversário.\"";

  const dados = JSON.stringify({
    timeA: c.nomeMenor,
    timeB: c.nomeMaior,
    jogos: c.jogos,
    vitoriasA: c.vitoriasMenor,
    vitoriasB: c.vitoriasMaior,
    empates: c.empates,
    golsA: c.golsMenor,
    golsB: c.golsMaior,
    maiorGoleadaA: c.goleadaMenor,
    maiorGoleadaB: c.goleadaMaior,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GROQ_TIMEOUT_MS);

  try {
    const resp = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          { role: "system", content: system },
          { role: "user", content: "Retrospecto do confronto: " + dados },
        ],
        temperature: 1.05,
        max_tokens: 120,
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      throw new Error(`Groq respondeu HTTP ${resp.status}`);
    }

    const json = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const bruto = json.choices?.[0]?.message?.content;
    return sanitizar(bruto);
  } finally {
    clearTimeout(timer);
  }
}

// Limpa o texto da IA: tira espaços, aspas externas e quebras; corta no limite.
function sanitizar(texto: string | undefined | null): string | null {
  if (!texto) return null;
  let t = texto.replace(/\s+/g, " ").trim();
  t = t.replace(/^["'“”']+|["'“”']+$/g, "").trim();
  if (!t) return null;
  if (t.length > MAX_CHARS) t = t.slice(0, MAX_CHARS).trim();
  return t;
}
