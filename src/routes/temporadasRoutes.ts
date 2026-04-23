// src/routes/temporadasRoutes.ts
import { Router } from "express";
import { requireAuth } from "../middlewares/requireAuth.js";
import { listarTemporadas } from "../controllers/temporadasController.js";

const router = Router();
router.use(requireAuth);
router.get("/", listarTemporadas);

export default router;
