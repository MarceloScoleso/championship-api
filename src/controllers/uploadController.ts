// src/controllers/uploadController.ts
// Upload de foto de perfil — valida por magic bytes (não por mimetype/extensão do cliente)
// e persiste via uploadStorage (disco ou Cloudinary, escolhido por env).

import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import type { Request, Response } from "express";
import { uploadStorage } from "../lib/uploadStorage.js";

// MIMEs aceitos — SVG fica DE FORA de propósito (vetor de XSS quando servido inline).
const MIMES_PERMITIDOS = new Set(["image/jpeg", "image/png", "image/webp"]);

export const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    // Pré-filtro barato: rejeita o que claramente não é imagem antes de gastar memória.
    // A validação real (por magic bytes) acontece no handler.
    cb(null, MIMES_PERMITIDOS.has(file.mimetype));
  },
});

export async function uploadFotoPerfil(req: Request, res: Response): Promise<void> {
  if (!req.file) {
    res.status(400).json({ sucesso: false, erro: "Nenhum arquivo enviado" });
    return;
  }

  const detectado = await fileTypeFromBuffer(req.file.buffer);
  if (!detectado || !MIMES_PERMITIDOS.has(detectado.mime)) {
    res.status(400).json({
      sucesso: false,
      codigo:  "INVALID_FILE_TYPE",
      erro:    "Arquivo inválido. Apenas imagens JPEG, PNG ou WebP são aceitas.",
    });
    return;
  }

  const url = await uploadStorage.save({
    buffer: req.file.buffer,
    userId: (req as any).user.id,
    ext:    detectado.ext,
  });

  // Para storage de disco com BASE_URL não setada, monta com base no request.
  const final = url.startsWith("http") ? url : `${req.protocol}://${req.get("host")}${url}`;
  res.json({ sucesso: true, dados: { url: final } });
}
