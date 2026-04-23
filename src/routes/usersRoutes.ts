// src/routes/usersRoutes.ts
import { Router } from "express";
import { requireAuth } from "../middlewares/requireAuth.js";
import { validate } from "../middlewares/validate.js";
import { atualizarFotoPerfilSchema } from "../types/schemas.js";
import { atualizarFotoPerfil } from "../controllers/usersController.js";
import { upload, uploadFotoPerfil } from "../controllers/uploadController.js";

const router = Router();

router.post("/foto-perfil/upload", requireAuth, upload.single("foto"), uploadFotoPerfil);
router.put("/foto-perfil",         requireAuth, validate(atualizarFotoPerfilSchema), atualizarFotoPerfil);

export default router;
