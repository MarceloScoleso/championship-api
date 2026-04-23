// src/controllers/eventsController.ts
// GET /events — stream SSE autenticado.
//
// Entrega eventos que afetam o usuário (quando o array userIds do evento
// contém o req.user.id). Heartbeat a cada 30s para manter a conexão
// viva através de proxies.

import type { Request, Response } from "express";
import { eventBus, type AppEvent } from "../services/eventBus.js";

export function streamEventos(req: Request, res: Response): void {
  const userId = req.user!.id;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  // Evento inicial de "hello" — confirma conexão aberta
  res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, userId })}\n\n`);

  const unsubscribe = eventBus.subscribe((ev: AppEvent) => {
    if (!ev.userIds.includes(userId)) return;
    res.write(`event: ${ev.type}\n`);
    res.write(`data: ${JSON.stringify({ ...ev.payload, timestamp: ev.timestamp })}\n\n`);
  });

  const heartbeat = setInterval(() => {
    res.write(`: ping\n\n`);
  }, 30_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  });
}
