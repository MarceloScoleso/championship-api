// src/services/emailService.ts
// Envio de emails transacionais (ex.: código de redefinição de senha).
//
// A configuração de SMTP vem 100% de variáveis de ambiente. Se faltar algo,
// falhamos de forma EXPLÍCITA — em vez de deixar o nodemailer cair no host
// padrão (localhost:587), que em produção gera ECONNREFUSED 127.0.0.1:587.

import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { logger } from "../lib/logger.js";

interface SmtpConfig {
  host:   string;
  port:   number;
  secure: boolean;
  user:   string;
  pass:   string;
  from:   string;
}

/**
 * Lê e valida a configuração de SMTP do ambiente.
 * Lança um erro de configuração claro listando o que está faltando,
 * em vez de deixar o transport cair silenciosamente em localhost.
 */
function obterConfigSMTP(): SmtpConfig {
  const host = process.env.SMTP_HOST?.trim();
  const port = process.env.SMTP_PORT?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS;

  const faltando: string[] = [];
  if (!host) faltando.push("SMTP_HOST");
  if (!port) faltando.push("SMTP_PORT");
  if (!user) faltando.push("SMTP_USER");
  if (!pass) faltando.push("SMTP_PASS");

  if (faltando.length > 0) {
    throw new Error(
      `Configuração de SMTP incompleta. Variáveis ausentes: ${faltando.join(", ")}. ` +
      `Defina-as no ambiente (ex.: painel do Render) para habilitar o envio de email.`
    );
  }

  const portNum = Number(port);
  if (!Number.isInteger(portNum) || portNum <= 0) {
    throw new Error(`SMTP_PORT inválido: "${port}". Use um número (ex.: 587 ou 465).`);
  }

  // secure: se SMTP_SECURE não for informado, deriva da porta (465 = TLS implícito).
  const secure =
    process.env.SMTP_SECURE != null
      ? process.env.SMTP_SECURE.trim().toLowerCase() === "true"
      : portNum === 465;

  const from = process.env.SMTP_FROM?.trim() || `"Championship API" <${user!}>`;

  return { host: host!, port: portNum, secure, user: user!, pass: pass!, from };
}

/**
 * Valida a configuração de SMTP na inicialização do servidor.
 * Não derruba o processo — apenas avisa em log que o envio de email está
 * desabilitado, para que o restante da API continue funcionando.
 */
export function validarConfigSMTP(): void {
  try {
    const cfg = obterConfigSMTP();
    logger.info("Configuração de SMTP carregada", {
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      user: cfg.user,
    });
  } catch (err) {
    logger.warn(
      "SMTP não configurado — envio de email (ex.: redefinição de senha) está DESABILITADO",
      { motivo: err instanceof Error ? err.message : String(err) }
    );
  }
}

function criarTransporte(): Transporter {
  const cfg = obterConfigSMTP();
  return nodemailer.createTransport({
    host:   cfg.host,
    port:   cfg.port,
    secure: cfg.secure,
    // Em portas não-seguras (587/2525) força STARTTLS — evita handshake travado.
    requireTLS: !cfg.secure,
    auth:   { user: cfg.user, pass: cfg.pass },
    // Timeouts curtos: falha rápido e claro em vez de pendurar até ETIMEDOUT genérico.
    connectionTimeout: 10_000, // 10s para abrir o socket
    greetingTimeout:   10_000, // 10s para o servidor responder o saudação
    socketTimeout:     15_000, // 15s de inatividade
  });
}

/**
 * Envia o código de verificação (OTP) para o usuário redefinir a senha
 * direto no app — sem link, sem deep link, sem URL de frontend.
 */
export async function enviarCodigoRedefinicaoSenha(
  email: string,
  codigo: string
): Promise<void> {
  // criarTransporte() lança erro claro se o SMTP não estiver configurado,
  // em vez de tentar conectar em localhost:587.
  const cfg = obterConfigSMTP();
  const transporte = criarTransporte();

  await transporte.sendMail({
    from:    cfg.from,
    to:      email,
    subject: "Código de redefinição de senha",
    text:
      `Seu código de redefinição é: ${codigo}\n\n` +
      `Ele é válido por 15 minutos. Se não foi você, ignore este email.`,
    html: `
      <p>Você solicitou a redefinição da sua senha.</p>
      <p>Use o código abaixo no app para criar uma nova senha (válido por 15 minutos):</p>
      <p style="font-size:24px;font-weight:bold;letter-spacing:4px">${codigo}</p>
      <p>Se não foi você, ignore este email.</p>
    `,
  });
}
