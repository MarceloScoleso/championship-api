// src/server.ts
// Ponto de entrada da aplicação.
//
// Responsabilidades:
//   1. Carregar variáveis de ambiente (.env)
//   2. Testar a conexão com o banco antes de subir
//   3. Iniciar o servidor na porta configurada
 
import "dotenv/config"; // Deve ser o primeiro import!
import app from "./app.js";
import prisma from "./lib/prisma.js";
import { validarConfigSMTP } from "./services/emailService.js";
 
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;
 
async function main() {
  // Testa a conexão com o banco antes de abrir o servidor
  // Se falhar aqui, o processo encerra com erro legível
  try {
    await prisma.$connect();
    console.log("✅ Conexão com o banco de dados estabelecida");
  } catch (error) {
    console.error("❌ Falha ao conectar com o banco de dados:", error);
    process.exit(1);
  }

  // Valida config de SMTP na subida (não derruba o processo, só avisa em log)
  validarConfigSMTP();

  const server = app.listen(PORT, () => {
    console.log(`🚀 Servidor rodando em http://localhost:${PORT}`);
    console.log(`📋 Health check: http://localhost:${PORT}/health`);
    console.log(`⚽ Times: http://localhost:${PORT}/api/times`);
    console.log(`🏆 Campeonatos: http://localhost:${PORT}/api/campeonatos`);
  });
 
  // Graceful shutdown: fecha conexões limpamente ao encerrar (SIGTERM vem do Render/Docker)
  const shutdown = async (signal: string) => {
    console.log(`\n⚠️  Sinal ${signal} recebido. Encerrando servidor...`);
    server.close(async () => {
      await prisma.$disconnect();
      console.log("👋 Servidor encerrado com sucesso");
      process.exit(0);
    });
  };
 
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
 
main();