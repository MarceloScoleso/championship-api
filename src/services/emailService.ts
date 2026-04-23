import nodemailer from "nodemailer";

function criarTransporte() {
  return nodemailer.createTransport({
    host:   process.env.SMTP_HOST,
    port:   Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

export async function enviarEmailRedefinicaoSenha(
  email: string,
  token: string
): Promise<void> {
  const baseUrl   = process.env.APP_URL ?? "http://localhost:3000";
  const link      = `${baseUrl}/redefinir-senha?token=${token}`;
  const transporte = criarTransporte();

  await transporte.sendMail({
    from:    process.env.SMTP_FROM ?? `"Championship API" <noreply@championship.app>`,
    to:      email,
    subject: "Redefinição de senha",
    html: `
      <p>Você solicitou a redefinição da sua senha.</p>
      <p>Clique no link abaixo para criar uma nova senha (válido por 1 hora):</p>
      <p><a href="${link}">${link}</a></p>
      <p>Se não foi você, ignore este email.</p>
    `,
  });
}
