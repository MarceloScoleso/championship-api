// src/app.ts — v5 (auth + rate limit + observabilidade)
 
import express from "express";
import cors    from "cors";
import helmet  from "helmet";
 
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
 
const app = express();
 
// ── Segurança e parsing ───────────────────────────────────────
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN || "*", methods: ["GET", "POST", "PUT", "PATCH", "DELETE"] }));
app.use(express.json({ limit: "1mb" }));
app.use("/uploads", express.static("uploads"));
 
// ── Observabilidade ───────────────────────────────────────────
app.use(requestLogger);
 
// ── Rate limit global (por IP) ────────────────────────────────
app.use(createRateLimiter({ windowMs: 60_000, max: 100 }));
 
// ── Health check (sem auth — usado por load balancer / Render) ─
app.get("/health", (_req, res) => {
  res.json({ status: "ok", versao: "5.0.0", timestamp: new Date().toISOString() });
});
 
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
 
// ── Error handlers (sempre por último) ───────────────────────
app.use(notFoundHandler);
app.use(errorHandler);
 
export default app;