// src/middlewares/validate.ts
// Middleware de validação reutilizável com Zod.
//
// Recebe um schema Zod, valida req.body e passa o dado já parseado
// para o próximo middleware via res.locals — sem try/catch nos controllers.
 
import type { Request, Response, NextFunction } from "express";
import { z } from "zod";

export function validate<T>(schema: z.ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.parse(req.body);

    res.locals.body = parsed as T;

    next();
  };
}