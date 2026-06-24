// src/routes/timesRoutes.ts
import { Router } from "express";
import { validate } from "../middlewares/validate.js";
import { requireAuth } from "../middlewares/requireAuth.js";
import { criarTimeSchema, atualizarTimeSchema } from "../types/schemas.js";
import {
  criarTime, listarTimes, buscarTime, atualizarTime, deletarTime, buscarStatsTime, buscarHistoricoTime,
  buscarConfrontos, buscarConfrontoDetalhe,
} from "../controllers/timesController.js";

const router = Router();

// Todas as rotas exigem autenticação — Times são recursos do usuário logado
router.use(requireAuth);

router.get("/",             listarTimes);
router.get("/:id",          buscarTime);
router.get("/:id/stats",    buscarStatsTime);
router.get("/:id/historico", buscarHistoricoTime);
router.get("/:id/confrontos", buscarConfrontos);
router.get("/:id/confronto/:adversarioId", buscarConfrontoDetalhe);
router.post("/",            validate(criarTimeSchema), criarTime);
router.patch("/:id",        validate(atualizarTimeSchema), atualizarTime);
router.delete("/:id",       deletarTime);

export default router;
 