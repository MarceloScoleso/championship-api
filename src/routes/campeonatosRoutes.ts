// src/routes/campeonatosRoutes.ts — v5
import { Router } from "express";
import { validate }         from "../middlewares/validate.js";
import { requireAuth }      from "../middlewares/requireAuth.js";
import { createRateLimiter, ipAndUserKeyFn } from "../lib/rateLimiter.js";
import { criarCampeonatoSchema, gerarPartidasSchema, inscreverTimesSchema, atualizarCampeonatoSchema, convidarMembroSchema } from "../types/schemas.js";
import {
  criarCampeonato, listarCampeonatos, buscarCampeonato,
  gerarPartidasCampeonato, buscarTabela, buscarChaveamento,
  buscarHistorico, inscreverTimes, removerTime, convidarMembro,
  atualizarCampeonato, buscarShotsResenha,
} from "../controllers/campeonatosController.js";
import { listarPartidas } from "../controllers/partidasController.js";
 
// Rate limiters específicos por endpoint
const tabelaLimiter  = createRateLimiter({ windowMs: 60_000, max: 20, keyFn: ipAndUserKeyFn });
const jogoLimiter    = createRateLimiter({ windowMs: 60_000, max: 30, keyFn: ipAndUserKeyFn });
 
const router = Router();
 
// Todas as rotas de campeonatos exigem autenticação
router.use(requireAuth);
 
router.get("/",                          listarCampeonatos);
router.post("/",                         validate(criarCampeonatoSchema), criarCampeonato);
router.get("/:id",                       buscarCampeonato);
router.patch("/:id",                     validate(atualizarCampeonatoSchema), atualizarCampeonato);
router.post("/:id/times",                validate(inscreverTimesSchema), inscreverTimes);
router.delete("/:id/times/:timeId",      removerTime);
router.post("/:id/gerar-partidas",       validate(gerarPartidasSchema), gerarPartidasCampeonato);
router.get("/:id/partidas",              jogoLimiter,   listarPartidas);
router.get("/:id/tabela",                tabelaLimiter, buscarTabela);
router.get("/:id/resenha/shots",         tabelaLimiter, buscarShotsResenha);
router.get("/:id/chaveamento",           buscarChaveamento);
router.get("/:id/bracket",               buscarChaveamento);   // alias REST
router.get("/:id/historico",             buscarHistorico);
router.post("/:id/membros",              validate(convidarMembroSchema), convidarMembro);
 
export default router;
 