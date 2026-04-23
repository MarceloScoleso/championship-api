// src/controllers/usersController.ts
import type { Request, Response, NextFunction } from "express";
import prisma from "../lib/prisma.js";
import type { AtualizarFotoPerfilInput } from "../types/schemas.js";

// ── PUT /users/foto-perfil ────────────────────────────────────
export async function atualizarFotoPerfil(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { fotoPerfil } = res.locals.body as AtualizarFotoPerfilInput;

    const user = await prisma.user.update({
      where:  { id: req.user!.id },
      data:   { fotoPerfil },
      select: { id: true, email: true, fotoPerfil: true, criadoEm: true },
    });

    res.json({ sucesso: true, dados: user });
  } catch (err) { next(err); }
}
