// src/types/express.d.ts
// Augmentation global do Express.
// Declara req.user uma vez — sem casting em nenhum controller ou middleware.
 
declare namespace Express {
  interface Request {
    user?: {
      id:         string;
      email:      string;
      fotoPerfil: string | null;
    };
  }
}
 