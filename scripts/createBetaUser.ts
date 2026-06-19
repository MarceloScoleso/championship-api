// scripts/createBetaUser.ts
// Cria (ou atualiza) um usuário com cargo global (default BETA), para liberar
// a feature de odds. Idempotente — pode rodar quantas vezes quiser.
//
// Credenciais vêm de variáveis de ambiente (NÃO hardcode senha aqui — vai pro git):
//   BETA_EMAIL  (default: flavio@gmail.com)
//   BETA_SENHA  (obrigatória)
//   BETA_ROLE   (default: BETA — USER | BETA | ADMIN)
//
//   BETA_SENHA="suaSenha" npx tsx scripts/createBetaUser.ts

import bcrypt from "bcrypt";
import prisma from "../src/lib/prisma.js";

const EMAIL = process.env.BETA_EMAIL ?? "flavio@gmail.com";
const SENHA = process.env.BETA_SENHA;
const ROLE = (process.env.BETA_ROLE ?? "BETA") as "USER" | "BETA" | "ADMIN";
const BCRYPT_ROUNDS = 12;

async function main() {
  if (!SENHA) {
    throw new Error('Defina a senha via env var BETA_SENHA, ex.: BETA_SENHA="..." npx tsx scripts/createBetaUser.ts');
  }

  const emailNorm = EMAIL.toLowerCase().trim();
  const passwordHash = await bcrypt.hash(SENHA, BCRYPT_ROUNDS);

  const user = await prisma.user.upsert({
    where: { email: emailNorm },
    // Se já existe: garante a role e reseta a senha para a combinada.
    // tokenVersion incrementa para invalidar tokens antigos.
    update: { role: ROLE, passwordHash, tokenVersion: { increment: 1 } },
    create: { email: emailNorm, passwordHash, role: ROLE },
    select: { id: true, email: true, role: true, criadoEm: true },
  });

  console.log("Usuário pronto:", user);
}

main()
  .catch((err) => {
    console.error("Falha ao criar usuário BETA:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
