// src/app.ts — v5 (auth + rate limit + observabilidade)

import express from "express";
import cors from "cors";
import helmet from "helmet";
import path from "node:path";

import { requestLogger } from "./middlewares/requestLogger.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandler.js";
import { createRateLimiter } from "./lib/rateLimiter.js";

import authRoutes        from "./routes/authRoutes.js";
import usersRoutes       from "./routes/usersRoutes.js";
import timesRoutes       from "./routes/timesRoutes.js";
import campeonatosRoutes from "./routes/campeonatosRoutes.js";
import partidasRoutes    from "./routes/partidasRoutes.js";
import dashboardRoutes   from "./routes/dashboardRoutes.js";
import rankingRoutes     from "./routes/rankingRoutes.js";
import highlightsRoutes  from "./routes/highlightsRoutes.js";
import temporadasRoutes  from "./routes/temporadasRoutes.js";
import eventsRoutes      from "./routes/eventsRoutes.js";
import oddsRoutes        from "./routes/oddsRoutes.js";

const app = express();

// Atrás do proxy do Render — sem isto, req.ip vira o IP do balancer
// e o rate limiter trataria todos os clientes como o mesmo.
app.set("trust proxy", 1);

// ── CORS — fail-closed ────────────────────────────────────────
// CORS_ORIGIN aceita CSV: "https://app.exemplo.com,https://staging.exemplo.com"
// Em produção é OBRIGATÓRIO definir; sem isso o servidor não sobe.
// Em dev, default permissivo para localhost facilita o trabalho.
const isProd = process.env.NODE_ENV === "production";
const corsRaw = process.env.CORS_ORIGIN?.trim();

if (isProd && !corsRaw) {
  throw new Error("CORS_ORIGIN é obrigatório em produção (lista CSV de origens permitidas)");
}

const allowedOrigins = corsRaw
  ? corsRaw.split(",").map((s) => s.trim()).filter(Boolean)
  : ["http://localhost:3000", "http://localhost:5173", "http://localhost:8081"];

// ── Segurança e parsing ───────────────────────────────────────
app.use(helmet());
app.use(
  cors({
    origin: (origin, cb) => {
      // Permite requests sem Origin (curl, mobile native, health checks)
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
      cb(new Error(`Origem não permitida: ${origin}`));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  })
);
app.use(express.json({ limit: "1mb" }));

// ── /uploads (storage em disco) com headers anti-XSS ──────────
// Quando CLOUDINARY_URL está setada, a pasta fica vazia mas o handler
// continua aqui — custo zero e protege qualquer arquivo legado servido.
const EXT_PERMITIDAS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

app.use("/uploads", (req, res, next) => {
  // Defesa em profundidade: filtra a extensão antes do static handler
  // (cobre arquivos legados que possam existir em disco de antes do hardening).
  if (!EXT_PERMITIDAS.has(path.extname(req.path).toLowerCase())) {
    res.status(404).json({ sucesso: false, erro: "Não encontrado" });
    return;
  }
  next();
});

app.use(
  "/uploads",
  express.static("uploads", {
    setHeaders(res) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'");
      res.setHeader("Content-Disposition", "inline");
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    },
    dotfiles: "deny",
  })
);

// ── Observabilidade ───────────────────────────────────────────
app.use(requestLogger);

// ── Health check (sem auth — usado por load balancer / Render) ─
// Fica ANTES do rate limiter: os probes do Render batem com frequência
// e não devem ser limitados (429) nem consumir a cota global por IP.
app.get("/health", (_req, res) => {
  res.json({ status: "ok", versao: "5.0.0", timestamp: new Date().toISOString() });
});

// ── Rate limit global (por IP) ────────────────────────────────
app.use(createRateLimiter({ windowMs: 60_000, max: 100 }));

// ── Rotas ─────────────────────────────────────────────────────
app.use("/api/auth",           authRoutes);
app.use("/api/users",          usersRoutes);
app.use("/api/times",          timesRoutes);
app.use("/api/campeonatos",    campeonatosRoutes);
app.use("/api/partidas",       partidasRoutes);
app.use("/api/dashboard",      dashboardRoutes);
app.use("/api/ranking-global", rankingRoutes);
app.use("/api/highlights",     highlightsRoutes);
app.use("/api/temporadas",     temporadasRoutes);
app.use("/api/events",         eventsRoutes);
app.use("/api/odds",           oddsRoutes);

// ── Error handlers (sempre por último) ───────────────────────
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
