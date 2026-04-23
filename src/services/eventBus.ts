// src/services/eventBus.ts
// Barramento de eventos in-process para distribuir atualizações via SSE.
//
// Escopo deliberadamente simples: single-process, in-memory.
// Se a API for escalada horizontalmente, trocar por Redis pub/sub —
// o contrato externo (EventBus.publish / EventBus.subscribe) não muda.

import { EventEmitter } from "node:events";

export type AppEventType =
  | "partida.resultado.registrado"
  | "partida.resultado.removido"
  | "campeonato.atualizado"
  | "time.criado"
  | "time.removido";

export interface AppEvent {
  type: AppEventType;
  userIds: string[];          // usuários afetados (dona(s) do recurso)
  payload: Record<string, unknown>;
  timestamp: string;
}

class EventBus {
  private emitter = new EventEmitter();
  constructor() { this.emitter.setMaxListeners(0); }

  publish(event: Omit<AppEvent, "timestamp">): void {
    const full: AppEvent = { ...event, timestamp: new Date().toISOString() };
    this.emitter.emit("event", full);
  }

  subscribe(handler: (e: AppEvent) => void): () => void {
    this.emitter.on("event", handler);
    return () => this.emitter.off("event", handler);
  }
}

export const eventBus = new EventBus();
