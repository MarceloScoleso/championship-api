// src/routes/highlightsRoutes.ts
import { Router } from "express";
import { requireAuth } from "../middlewares/requireAuth.js";
import { getHighlights } from "../controllers/highlightsController.js";

const router = Router();
router.use(requireAuth);
router.get("/", getHighlights);

export default router;
