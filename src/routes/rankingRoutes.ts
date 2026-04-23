// src/routes/rankingRoutes.ts
import { Router } from "express";
import { requireAuth } from "../middlewares/requireAuth.js";
import { rankingGlobal } from "../controllers/rankingController.js";

const router = Router();
router.use(requireAuth);
router.get("/", rankingGlobal);

export default router;
