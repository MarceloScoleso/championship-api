// src/services/authService.ts
// Toda a lógica de autenticação — separada de controllers e middlewares.

import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import prisma from "../lib/prisma.js";
import { BadRequestError, NotFoundError } from "../lib/errors.js";
import { enviarCodigoRedefinicaoSenha } from "./emailService.js";
import type { RoleGlobal } from "@prisma/client";
 
// ══════════════════════════════════════════════════════════════
// CONFIGURAÇÃO
// ══════════════════════════════════════════════════════════════
 
const JWT_SECRET     = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN ?? "7d";
const BCRYPT_ROUNDS  = 12; // custo recomendado para produção (≈300ms em hardware moderno)
 
function getSecret(): string {
  if (!JWT_SECRET) throw new Error("JWT_SECRET não configurado nas variáveis de ambiente");
  return JWT_SECRET;
}
 
// ══════════════════════════════════════════════════════════════
// TIPOS
// ══════════════════════════════════════════════════════════════
 
export interface TokenPayload {
  userId:       string;
  email:        string;
  tokenVersion: number;
}

export interface AuthResult {
  token: string;
  user: {
    id:         string;
    email:      string;
    fotoPerfil: string | null;
    role:       RoleGlobal;
    criadoEm:   Date;
  };
}
 
// ══════════════════════════════════════════════════════════════
// REGISTRO
// ══════════════════════════════════════════════════════════════
 
export async function registrar(email: string, senha: string): Promise<AuthResult> {
  // Normaliza email — evita duplicatas por case
  const emailNorm = email.toLowerCase().trim();
 
  const existente = await prisma.user.findUnique({ where: { email: emailNorm } });
  if (existente) {
    // Mensagem genérica — não confirma se o email existe (evita user enumeration)
    throw new BadRequestError("Não foi possível criar a conta com esses dados", "REGISTER_FAILED");
  }
 
  const passwordHash = await bcrypt.hash(senha, BCRYPT_ROUNDS);
 
  const user = await prisma.user.create({
    data: { email: emailNorm, passwordHash },
    select: { id: true, email: true, fotoPerfil: true, role: true, criadoEm: true, tokenVersion: true },
  });

  const token = assinarToken({ userId: user.id, email: user.email, tokenVersion: user.tokenVersion });
  const { tokenVersion: _, ...userPublic } = user;
  return { token, user: userPublic };
}
 
// ══════════════════════════════════════════════════════════════
// LOGIN
// ══════════════════════════════════════════════════════════════
 
export async function login(email: string, senha: string): Promise<AuthResult> {
  const emailNorm = email.toLowerCase().trim();
 
  const user = await prisma.user.findUnique({ where: { email: emailNorm } });
 
  // Timing-safe: sempre roda bcrypt mesmo se user não existir
  // Evita timing attack que revela se o email está cadastrado
  // Hash dummy VÁLIDO (formato $2b$, 60 chars) — o bcrypt nativo lança em hash malformado,
  // diferente do bcryptjs que era tolerante. Mantém o tempo de resposta constante.
  const senhaCorreta = user
    ? await bcrypt.compare(senha, user.passwordHash)
    : await bcrypt.compare(senha, "$2b$12$6KxXc912RGeRyxQIQLCHyuzlTodTUv5YZV9nEuI7k9bDa05Yh4ejW");
 
  if (!user || !senhaCorreta) {
    throw new BadRequestError("Email ou senha incorretos", "INVALID_CREDENTIALS");
  }

  const token = assinarToken({ userId: user.id, email: user.email, tokenVersion: user.tokenVersion });
  return { token, user: { id: user.id, email: user.email, fotoPerfil: user.fotoPerfil, role: user.role, criadoEm: user.criadoEm } };
}
 
// ══════════════════════════════════════════════════════════════
// VERIFICAÇÃO DE TOKEN
// ══════════════════════════════════════════════════════════════
 
export function verificarToken(token: string): TokenPayload {
  try {
    return jwt.verify(token, getSecret()) as TokenPayload;
  } catch {
    throw new BadRequestError("Token inválido ou expirado", "INVALID_TOKEN");
  }
}
 
// ══════════════════════════════════════════════════════════════
// ESQUECI MINHA SENHA
// ══════════════════════════════════════════════════════════════

export async function esquecerSenha(email: string): Promise<void> {
  const emailNorm = email.toLowerCase().trim();
  const user = await prisma.user.findUnique({ where: { email: emailNorm } });

  // Responde sempre com sucesso — evita user enumeration
  if (!user) return;

  // Invalida códigos anteriores do usuário
  await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });

  // Código OTP de 6 dígitos (com zeros à esquerda). Guardamos só o HASH no banco.
  const codigo     = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  const codigoHash = await bcrypt.hash(codigo, BCRYPT_ROUNDS);
  const expiresAt  = new Date(Date.now() + 15 * 60 * 1000); // 15 minutos

  await prisma.passwordResetToken.create({
    data: { userId: user.id, token: codigoHash, expiresAt },
  });

  await enviarCodigoRedefinicaoSenha(emailNorm, codigo);
}

// ══════════════════════════════════════════════════════════════
// REDEFINIR SENHA (via código OTP enviado por email)
// ══════════════════════════════════════════════════════════════

/**
 * Valida (sem consumir) o código OTP de reset de um usuário.
 * Retorna o usuário e o registro de reset válido, ou lança INVALID_RESET_CODE.
 * Mensagem genérica em qualquer falha — não revela se o email existe.
 */
async function validarCodigoReset(email: string, codigo: string) {
  const emailNorm = email.toLowerCase().trim();
  const user = await prisma.user.findUnique({ where: { email: emailNorm } });

  const invalido = () =>
    new BadRequestError("Código inválido ou expirado", "INVALID_RESET_CODE");

  if (!user) throw invalido();

  // Pega o código mais recente do usuário ainda válido e não usado.
  const registro = await prisma.passwordResetToken.findFirst({
    where:   { userId: user.id, usedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { criadoEm: "desc" },
  });

  if (!registro) throw invalido();

  const codigoConfere = await bcrypt.compare(codigo, registro.token);
  if (!codigoConfere) throw invalido();

  return { user, registro };
}

/**
 * Confere o código OTP sem consumi-lo (checagem não-destrutiva).
 * O código segue válido para o redefinirSenha em seguida.
 */
export async function verificarCodigoReset(email: string, codigo: string): Promise<void> {
  await validarCodigoReset(email, codigo);
}

export async function redefinirSenha(
  email: string,
  codigo: string,
  novaSenha: string
): Promise<void> {
  // Revalida e, só então, consome o código.
  const { user, registro } = await validarCodigoReset(email, codigo);

  const passwordHash = await bcrypt.hash(novaSenha, BCRYPT_ROUNDS);

  // Incrementa tokenVersion para invalidar JWTs emitidos antes da troca.
  // Marca o código como usado (single-use) e remove os demais do usuário.
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data:  { passwordHash, tokenVersion: { increment: 1 } },
    }),
    prisma.passwordResetToken.update({
      where: { id: registro.id },
      data:  { usedAt: new Date() },
    }),
    prisma.passwordResetToken.deleteMany({
      where: { userId: user.id, id: { not: registro.id } },
    }),
  ]);
}

// ══════════════════════════════════════════════════════════════
// ALTERAR SENHA (usuário autenticado)
// ══════════════════════════════════════════════════════════════

export async function alterarSenha(
  userId: string,
  senhaAtual: string,
  novaSenha: string
): Promise<{ token: string }> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError("Usuário");

  const senhaCorreta = await bcrypt.compare(senhaAtual, user.passwordHash);
  if (!senhaCorreta) {
    throw new BadRequestError("Senha atual incorreta", "WRONG_PASSWORD");
  }

  const passwordHash = await bcrypt.hash(novaSenha, BCRYPT_ROUNDS);

  // Incrementa tokenVersion para invalidar JWTs antigos; o token retornado
  // permite que o cliente que acabou de trocar a senha continue logado.
  const atualizado = await prisma.user.update({
    where: { id: userId },
    data:  { passwordHash, tokenVersion: { increment: 1 } },
    select: { id: true, email: true, tokenVersion: true },
  });

  const token = assinarToken({
    userId:       atualizado.id,
    email:        atualizado.email,
    tokenVersion: atualizado.tokenVersion,
  });
  return { token };
}

// ══════════════════════════════════════════════════════════════
// HELPERS PRIVADOS
// ══════════════════════════════════════════════════════════════

function assinarToken(payload: TokenPayload): string {
  return jwt.sign(payload, getSecret(), { expiresIn: JWT_EXPIRES_IN } as jwt.SignOptions);
}