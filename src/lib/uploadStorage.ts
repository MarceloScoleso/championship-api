// src/lib/uploadStorage.ts
// Storage de uploads com seleção automática: Cloudinary se CLOUDINARY_URL setada,
// senão disco local com hardening (magic bytes + headers restritivos vêm do app.ts).
//
// Por que adapter:
//   Render reinicia o filesystem — uploads em disco somem. Em produção real, usar
//   Cloudinary (free tier generoso). Em dev/local, disco basta. O código consumidor
//   (uploadController) não muda — só adiciona env var no Render.

import fs from "node:fs/promises";
import path from "node:path";
import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { logger } from "./logger.js";

export interface UploadStorage {
  /** Recebe o buffer já validado e devolve a URL pública do arquivo salvo. */
  save(args: { buffer: Buffer; userId: string; ext: string }): Promise<string>;
  /** Identifica o backend nos logs/health. */
  readonly backend: "disk" | "cloudinary";
}

// ══════════════════════════════════════════════════════════════
// DISCO (fallback) — serve via /uploads em src/app.ts
// ══════════════════════════════════════════════════════════════

class DiskUploadStorage implements UploadStorage {
  readonly backend = "disk" as const;
  private readonly dir = "uploads";
  private dirReady: Promise<void> | null = null;

  private ensureDir(): Promise<void> {
    if (!this.dirReady) this.dirReady = fs.mkdir(this.dir, { recursive: true }).then(() => undefined);
    return this.dirReady;
  }

  async save({ buffer, userId, ext }: { buffer: Buffer; userId: string; ext: string }): Promise<string> {
    await this.ensureDir();
    const filename = `avatar-${userId}-${Date.now()}.${ext}`;
    const filepath = path.join(this.dir, filename);
    await fs.writeFile(filepath, buffer);

    // BASE_URL deve ser definida em produção (ex: https://api.exemplo.com).
    // Sem ela, o caller precisa montar a URL com req.protocol/host.
    const base = process.env.BASE_URL ?? "";
    return `${base}/uploads/${filename}`;
  }
}

// ══════════════════════════════════════════════════════════════
// CLOUDINARY — produção
// ══════════════════════════════════════════════════════════════

class CloudinaryUploadStorage implements UploadStorage {
  readonly backend = "cloudinary" as const;

  constructor() {
    // CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME — auto-detectada
    cloudinary.config({ secure: true });
  }

  save({ buffer, userId }: { buffer: Buffer; userId: string; ext: string }): Promise<string> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: "avatars",
          public_id: `${userId}-${Date.now()}`,
          resource_type: "image",
          overwrite: false,
        },
        (err: Error | undefined, result: UploadApiResponse | undefined) => {
          if (err || !result) return reject(err ?? new Error("Cloudinary sem resposta"));
          resolve(result.secure_url);
        }
      );
      stream.end(buffer);
    });
  }
}

// ══════════════════════════════════════════════════════════════
// SELEÇÃO
// ══════════════════════════════════════════════════════════════

export const uploadStorage: UploadStorage = (() => {
  if (process.env.CLOUDINARY_URL) {
    logger.info("Upload storage: Cloudinary");
    return new CloudinaryUploadStorage();
  }
  logger.info("Upload storage: disco local (uploads/)");
  return new DiskUploadStorage();
})();
