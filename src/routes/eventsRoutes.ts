// src/routes/eventsRoutes.ts
import { Router } from "express";
import { requireAuthSSE } from "../middlewares/requireAuthSSE.js";
import { streamEventos } from "../controllers/eventsController.js";

const router = Router();
router.get("/", requireAuthSSE, streamEventos);

export default router;
