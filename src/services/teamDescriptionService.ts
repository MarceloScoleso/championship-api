// src/services/teamDescriptionService.ts
// Descrição "engraçada" da carreira de um time, gerada por IA (Groq —
// llama-3.3-70b-versatile, free tier) e CACHEADA no banco.
//
// Estratégia de cache:
//   - Calculamos um hash determinístico do estado relevante (números de carreira).
//   - Se o hash bate com `time.descricaoIAHash` e já existe `descricaoIA`,
//     servimos o texto cacheado SEM chamar a IA.
//   - Se mudou (ou nunca foi gerado) e há GROQ_API_KEY, chamamos a Groq via REST
//     (formato OpenAI chat/completions). Em sucesso, persistimos texto + fonte +
//     hash + timestamp.
//   - Cooldown de falha: ao falhar, gravamos o hash + timestamp (texto null). Se o
//     mesmo hash falhou há menos de 6h, NÃO retentamos — evita tempestade de retries.
//     Só retenta após 6h ou quando o histórico mudar (hash novo).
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

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile"; // alternativa leve: "llama-3.1-8b-instant"
const GROQ_TIMEOUT_MS = 6_000;
const MAX_CHARS = 240;
// Versão do prompt: entra no hash para invalidar o cache quando o estilo muda.
// Bump aqui força todos os times a regenerarem a descrição uma vez.
const PROMPT_VERSION = "v2-zoeira";
// Janela de espera antes de retentar uma geração que falhou para o mesmo estado.
const COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6h

// ══════════════════════════════════════════════════════════════
// HASH DETERMINÍSTICO
// JSON estável (ordem fixa das chaves) → sha256. Igual entrada, igual hash.
// ══════════════════════════════════════════════════════════════
export function hashEstado(estado: DescricaoEstado): string {
  // Reconstrói o objeto numa ordem de chaves fixa para um JSON canônico.
  // PROMPT_VERSION entra primeiro: mudar o estilo do prompt invalida o cache.
  const canonico = JSON.stringify([
    PROMPT_VERSION,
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

  // 3. Cooldown de falha: mesmo hash, sem texto e falhou há menos de 6h → não retenta.
  if (
    time.descricaoIAHash === hash &&
    !time.descricaoIA &&
    time.descricaoIAEm &&
    Date.now() - time.descricaoIAEm.getTime() < COOLDOWN_MS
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
    const texto = await gerarViaGroq(estado, apiKey);
    if (!texto) {
      // Resposta vazia conta como falha: marca o cooldown para não martelar a IA.
      await registrarFalha(time.id, hash);
      return { texto: null, fonte: null, atualizadoEm: null };
    }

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
    // Marca o cooldown (hash + timestamp, texto null) para não retentar em tempestade.
    await registrarFalha(time.id, hash);
    return { texto: null, fonte: null, atualizadoEm: null };
  }
}

// Registra uma falha de geração: grava o hash do estado e o timestamp (texto null),
// ativando o cooldown de 6h. Best-effort — não propaga erro de escrita.
async function registrarFalha(timeId: string, hash: string): Promise<void> {
  try {
    await prisma.time.update({
      where: { id: timeId },
      data: {
        descricaoIA: null,
        descricaoIAFonte: null,
        descricaoIAHash: hash,
        descricaoIAEm: new Date(),
      },
    });
  } catch (err) {
    logger.warn("Falha ao registrar cooldown da descrição IA", {
      timeId,
      motivo: err instanceof Error ? err.message : String(err),
    });
  }
}

// ══════════════════════════════════════════════════════════════
// CHAMADA À GROQ (REST chat/completions estilo OpenAI + fetch + timeout curto)
// ══════════════════════════════════════════════════════════════
async function gerarViaGroq(estado: DescricaoEstado, apiKey: string): Promise<string | null> {
  const system =
    "Você é o zoeiro oficial do grupo de futebol no WhatsApp e escreve com humor de Twitter/X " +
    "esportivo brasileiro: criativo, ágil e engraçado, com gíria atual e referência de meme quando " +
    "encaixa. Descrição CURTA e ENGRAÇADA do time, baseada SOMENTE nos números.\n\n" +
    "Regras: 1–2 frases, máx 240 caracteres, pt-BR, sem emojis/aspas/hashtags. Cite os números " +
    "marcantes (títulos, vices, sequências, goleadas, aproveitamento, jogos sem sofrer). No MÁXIMO " +
    "uma gíria/meme por texto, só se encaixar natural. Time bom: exaltação zombeteira. Time ruim: " +
    "zoeira leve, sem ofensa pesada/preconceito. Responda só com a descrição.\n\n" +
    "Gírias/memes possíveis (sem forçar): farmar aura, ganhar/perder aura, aura negativa, 67 (algo " +
    "absurdo/insano), GOAT, joga muito, monstro, amarelão, freguês, pipoca em jogo grande, caiu de " +
    "produção, zebra, tankar, é nóis, chocante.\n\n" +
    "Exemplos de TOM (não copiar):\n" +
    "- \"3 títulos e 8 vitórias seguidas: esse time não joga, farma aura. Adversário já entra perdendo no psicológico.\"\n" +
    "- \"12 jogos, 2 vitórias e tomando de todo mundo: a aura tá no negativo, mas a resenha agradece.\"\n" +
    "- \"7 jogos sem sofrer gol, a zaga é nível 67. Ataque tímido, mas quem precisa marcar se ninguém te vence?\"\n" +
    "- \"Vice de novo? Coleciona final como quem coleciona figurinha que falta a última. Amarelão clássico.\"";

  const dados = JSON.stringify({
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
          { role: "user", content: "Dados do time: " + dados },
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
  // Remove aspas envolventes que a IA às vezes insiste em colocar.
  t = t.replace(/^["'“”']+|["'“”']+$/g, "").trim();
  if (!t) return null;
  if (t.length > MAX_CHARS) t = t.slice(0, MAX_CHARS).trim();
  return t;
}
