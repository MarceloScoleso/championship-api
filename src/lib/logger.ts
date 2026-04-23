// src/lib/logger.ts
// Logger estruturado em JSON.
//
// Por que JSON e não texto?
//   Datadog, Loki, CloudWatch e afins indexam JSON automaticamente.
//   Em dev, a saída é legível; em prod, é parseável por qualquer stack de observabilidade.
//
// Interface deliberadamente simples — não depende de winston/pino agora,
// mas pode ser trocado sem mudar quem consome (só este arquivo muda).
 
type LogLevel = "info" | "warn" | "error" | "debug";
 
interface LogEntry {
  level:     LogLevel;
  message:   string;
  timestamp: string;
  [key: string]: unknown; // campos extras livremente adicionados
}
 
function escrever(level: LogLevel, message: string, extra: Record<string, unknown> = {}): void {
  const entry: LogEntry = {
    level,
    message,
    timestamp: new Date().toISOString(),
    env: process.env.NODE_ENV,
    ...extra,
  };
 
  // Em dev: formatação legível; em prod: JSON puro para ingestão
  if (process.env.NODE_ENV === "development") {
    const cor = { info: "\x1b[36m", warn: "\x1b[33m", error: "\x1b[31m", debug: "\x1b[90m" }[level];
    console.log(`${cor}[${level.toUpperCase()}]\x1b[0m ${message}`, Object.keys(extra).length ? extra : "");
  } else {
    console.log(JSON.stringify(entry));
  }
}
 
export const logger = {
  info:  (msg: string, extra?: Record<string, unknown>) => escrever("info",  msg, extra),
  warn:  (msg: string, extra?: Record<string, unknown>) => escrever("warn",  msg, extra),
  error: (msg: string, extra?: Record<string, unknown>) => escrever("error", msg, extra),
  debug: (msg: string, extra?: Record<string, unknown>) => escrever("debug", msg, extra),
};