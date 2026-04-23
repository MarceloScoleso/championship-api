// src/lib/rateLimiter.ts
// Rate limiter com sliding window em memória.
//
// DESIGN:
//   - Interface RateLimiterStore permite trocar a implementação (ex: Redis)
//     sem mudar nada fora deste arquivo
//   - Sliding window: mais justo que fixed window — não permite burst no limite
//   - Chave: pode ser IP, userId, ou IP+userId combinados
//   - Limpeza automática via setInterval — sem memory leak em produção
//
// TROCA PARA REDIS (quando necessário):
//   Implementar RedisRateLimiterStore com a mesma interface RateLimiterStore
//   e passar como parâmetro para createRateLimiter(). Zero mudança nos middlewares.
 
import type { Request, Response, NextFunction } from "express";
import { logger } from "./logger.js";
 
// ══════════════════════════════════════════════════════════════
// INTERFACE — permite troca por Redis sem mudar consumers
// ══════════════════════════════════════════════════════════════
 
export interface RateLimiterStore {
  /** Incrementa o contador e retorna o número de hits na janela atual */
  hit(key: string, windowMs: number): Promise<number>;
  /** Remove entradas expiradas (chamado periodicamente) */
  cleanup?(): void;
}
 
// ══════════════════════════════════════════════════════════════
// IMPLEMENTAÇÃO EM MEMÓRIA — sliding window
// ══════════════════════════════════════════════════════════════
 
interface HitRecord {
  timestamps: number[]; // epoch ms de cada hit
}
 
class MemoryRateLimiterStore implements RateLimiterStore {
  private readonly store = new Map<string, HitRecord>();
 
  async hit(key: string, windowMs: number): Promise<number> {
    const now = Date.now();
    const janela = now - windowMs;
 
    const registro = this.store.get(key) ?? { timestamps: [] };
 
    // Remove hits fora da janela (sliding window)
    registro.timestamps = registro.timestamps.filter((t) => t > janela);
    registro.timestamps.push(now);
 
    this.store.set(key, registro);
    return registro.timestamps.length;
  }
 
  cleanup(): void {
    const now = Date.now();
    for (const [key, registro] of this.store) {
      // Remove entradas sem hits recentes (mais de 10 minutos)
      if (registro.timestamps.length === 0 || registro.timestamps[registro.timestamps.length - 1]! < now - 600_000) {
        this.store.delete(key);
      }
    }
  }
}
 
// Instância singleton — compartilhada entre todos os limiters
const memoryStore = new MemoryRateLimiterStore();
 
// Limpeza a cada 5 minutos para evitar memory leak
setInterval(() => memoryStore.cleanup(), 5 * 60 * 1000).unref(); // .unref() não bloqueia shutdown
 
// ══════════════════════════════════════════════════════════════
// FACTORY DE MIDDLEWARE
// ══════════════════════════════════════════════════════════════
 
export interface RateLimitOptions {
  windowMs: number;   // tamanho da janela em ms
  max:      number;   // máximo de hits na janela
  keyFn?:   (req: Request) => string; // função de chave customizável
  store?:   RateLimiterStore;         // injeção da store (default: memória)
  message?: string;
}
 
/**
 * Cria um middleware de rate limit configurável.
 *
 * Exemplos:
 *   app.use(createRateLimiter({ windowMs: 60_000, max: 100 }))         // global
 *   router.get("/tabela", createRateLimiter({ windowMs: 60_000, max: 20 }), handler)
 */
export function createRateLimiter(opts: RateLimitOptions) {
  const {
    windowMs,
    max,
    store = memoryStore,
    message = "Muitas requisições. Tente novamente em breve.",
    keyFn = defaultKeyFn,
  } = opts;
 
  return async function rateLimitMiddleware(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const key = keyFn(req);
    const hits = await store.hit(key, windowMs);
 
    // Headers padrão de rate limit (compatível com RFC 6585)
    res.setHeader("X-RateLimit-Limit",     max);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, max - hits));
    res.setHeader("X-RateLimit-Reset",     Math.ceil((Date.now() + windowMs) / 1000));
 
    if (hits > max) {
      logger.warn("Rate limit excedido", { key, hits, max, path: req.path });
      res.status(429).json({
        sucesso:  false,
        codigo:   "RATE_LIMIT_EXCEEDED",
        erro:     message,
        retryAfter: Math.ceil(windowMs / 1000),
      });
      return;
    }
 
    next();
  };
}
 
// ══════════════════════════════════════════════════════════════
// FUNÇÕES DE CHAVE PRÉ-DEFINIDAS
// ══════════════════════════════════════════════════════════════
 
/** Chave por IP — para rate limit global (sem autenticação) */
export function defaultKeyFn(req: Request): string {
  const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
  return `ip:${ip}`;
}
 
/** Chave por userId (quando autenticado) + fallback para IP */
export function userKeyFn(req: Request): string {
  const userId = req.user?.id;
  if (userId) return `user:${userId}`;
  const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
  return `ip:${ip}`;
}
 
/** Chave combinada IP + userId — mais granular */
export function ipAndUserKeyFn(req: Request): string {
  const ip     = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const userId = req.user?.id ?? "anon";
  return `ip:${ip}:user:${userId}`;
}