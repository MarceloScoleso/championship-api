// src/types/express.d.ts
// Augmentation global do Express.
// Declara req.user uma vez — sem casting em nenhum controller ou middleware.
 
import type { RoleGlobal } from "@prisma/client";

// `declare global` é necessário: o import acima torna este arquivo um módulo,
// e sem o `global` o `namespace Express` deixaria de augmentar o tipo global.
declare global {
  namespace Express {
    interface Request {
      user?: {
        id:         string;
        email:      string;
        fotoPerfil: string | null;
        role:       RoleGlobal;
      };
    }
  }
}
 