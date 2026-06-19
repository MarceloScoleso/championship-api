// src/middlewares/requireRole.ts
// Gate de autorização por cargo GLOBAL da conta (RoleGlobal).
//
// Diferente de assertPermissao (authorizationService), que controla acesso
// POR campeonato. Aqui o controle é no nível do app inteiro — usado para
// liberar funcionalidades em teste (ex.: sistema de bets) só para cargos
// específicos.
//
// ADMIN sempre passa (acesso total à plataforma).
//
// Uso (sempre DEPOIS de requireAuth, que popula req.user.role):
//   router.use("/bets", requireAuth, requireRole("BETA"), betsRoutes);

import type { Request, Response, NextFunction } from "express";
import type { RoleGlobal } from "@prisma/client";
import { ForbiddenError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";

export function requireRole(...rolesPermitidas: RoleGlobal[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const role = req.user?.role;

    // ADMIN tem acesso a tudo; demais precisam estar na lista
    if (role === "ADMIN" || (role && rolesPermitidas.includes(role))) {
      next();
      return;
    }

    logger.warn("Acesso negado por cargo global insuficiente", {
      userId: req.user?.id,
      role,
      requerido: rolesPermitidas,
      path: req.path,
    });
    next(new ForbiddenError());
  };
}
