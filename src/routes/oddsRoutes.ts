// src/routes/oddsRoutes.ts
// Motor de odds (probabilidades para card compartilhável).
// Restrito ao cargo global BETA (ADMIN passa) — o gate fica aqui, não só no app.

import { Router } from "express";
import { requireAuth } from "../middlewares/requireAuth.js";
import { requireRole } from "../middlewares/requireRole.js";
import { getOddsCampeonato } from "../controllers/oddsController.js";

const router = Router();

router.use(requireAuth, requireRole("BETA"));

router.get("/campeonatos/:id", getOddsCampeonato);

export default router;
