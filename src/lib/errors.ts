// src/lib/errors.ts
// Hierarquia de erros de domínio.
//
// Por que erros customizados?
//   - O errorHandler central consegue distinguir erros de negócio (4xx)
//     de erros inesperados (5xx) sem precisar checar strings de mensagem
//   - Cada erro carrega o HTTP status correto — o controller só faz next(err)
//   - Stack trace preservado para debugging
 
export class AppError extends Error {
  constructor(
    public readonly message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
    this.name = "AppError";
    Error.captureStackTrace(this, this.constructor);
  }
}
 
// 400 — entrada inválida (regra de negócio)
export class BadRequestError extends AppError {
  constructor(message: string, code = "BAD_REQUEST") {
    super(message, 400, code);
    this.name = "BadRequestError";
  }
}
 
// 403 — autenticado, mas sem permissão (ex.: cargo global insuficiente)
export class ForbiddenError extends AppError {
  constructor(message = "Acesso negado", code = "FORBIDDEN") {
    super(message, 403, code);
    this.name = "ForbiddenError";
  }
}

// 404 — recurso não encontrado
export class NotFoundError extends AppError {
  constructor(resource: string, id?: string) {
    const msg = id ? `${resource} '${id}' não encontrado` : `${resource} não encontrado`;
    super(msg, 404, "NOT_FOUND");
    this.name = "NotFoundError";
  }
}
 
// 409 — conflito de estado
export class ConflictError extends AppError {
  constructor(message: string, code = "CONFLICT") {
    super(message, 409, code);
    this.name = "ConflictError";
  }
}
 
// 422 — entidade não processável (validação de integridade)
export class IntegrityError extends AppError {
  constructor(message: string) {
    super(message, 422, "INTEGRITY_ERROR");
    this.name = "IntegrityError";
  }
}