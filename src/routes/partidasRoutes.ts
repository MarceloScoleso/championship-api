// src/routes/partidasRoutes.ts — v6
import { Router } from "express";
import { validate }    from "../middlewares/validate.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { registrarResultadoSchema } from "../types/schemas.js";
import {
  buscarPartida,
  registrarResultado,
  removerResultado,
  listarLogs,
  listarPartidasDoUsuario,
} from "../controllers/partidasController.js";

const router = Router();

router.use(requireAuth);

// Cross-campeonato: partidas de todos os campeonatos do usuário (com filtros/paginação)
router.get("/",                 listarPartidasDoUsuario);

router.get("/:id",              buscarPartida);
router.get("/:id/logs",         listarLogs);
router.post("/:id/resultado",   validate(registrarResultadoSchema), registrarResultado);
router.delete("/:id/resultado", removerResultado);

export default router;