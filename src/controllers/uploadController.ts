// src/controllers/uploadController.ts
import multer from "multer";
import path from "path";
import type { Request, Response } from "express";

const storage = multer.diskStorage({
  destination: "uploads/",
  filename: (req, _file, cb) =>
    cb(null, `avatar-${(req as any).user.id}-${Date.now()}${path.extname(_file.originalname)}`),
});

export const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    cb(null, allowed.includes(file.mimetype));
  },
});

export async function uploadFotoPerfil(req: Request, res: Response): Promise<void> {
  if (!req.file) {
    res.status(400).json({ sucesso: false, erro: "Nenhum arquivo enviado" });
    return;
  }
  const base = process.env.BASE_URL ?? `${req.protocol}://${req.get("host")}`;
  const url = `${base}/uploads/${req.file.filename}`;
  res.json({ sucesso: true, dados: { url } });
}
