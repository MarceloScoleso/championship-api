// prisma/seed.ts
// Seed completo — cria times, campeonatos e gera partidas para teste local.
 
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Limpando banco...");
  // Ordem importa: filhos antes dos pais
  await prisma.estatisticaPartida.deleteMany();
  await prisma.partida.deleteMany();
  await prisma.campeonatoTime.deleteMany();
  await prisma.grupo.deleteMany();
  await prisma.campeonato.deleteMany();
  await prisma.time.deleteMany();
  await prisma.user.deleteMany();

  console.log("👤 Criando usuário seed...");
  const user = await prisma.user.create({
    data: {
      email: "seed@championship.dev",
      passwordHash: await bcrypt.hash("seed1234", 10),
    },
  });

  console.log("⚽ Criando times...");
  const nomes = [
    "Barcelona do João", "Real Madrid do Pedro", "PSG do Carlos",
    "Manchester City do Marcos", "Bayern do André", "Juventus do Rafael",
    "Liverpool do Bruno", "Chelsea do Diego",
  ];

  const times = await Promise.all(
    nomes.map((nome) => prisma.time.create({ data: { nome, userId: user.id } }))
  );

  console.log("🏆 Criando campeonato Pontos Corridos...");
  await prisma.campeonato.create({
    data: {
      nome: "Liga dos Amigos - Temporada 1",
      tipo: "PONTOS_CORRIDOS",
      formatoMataMata: "JOGO_UNICO",
      userId: user.id,
      times: {
        create: times.slice(0, 4).map((t) => ({ timeId: t.id })),
      },
    },
  });

  console.log("🏆 Criando campeonato Mata-Mata...");
  await prisma.campeonato.create({
    data: {
      nome: "Copa dos Amigos - Mata-Mata",
      tipo: "MATA_MATA",
      formatoMataMata: "IDA_E_VOLTA",
      userId: user.id,
      times: {
        create: times.slice(0, 4).map((t) => ({ timeId: t.id })),
      },
    },
  });

  console.log("🏆 Criando campeonato Misto...");
  await prisma.campeonato.create({
    data: {
      nome: "Super Liga - Grupos + Mata-Mata",
      tipo: "MISTO",
      classificadosPorGrupo: 2,
      formatoMataMata: "JOGO_UNICO",
      userId: user.id,
      times: {
        create: times.map((t) => ({ timeId: t.id })),
      },
    },
  });
 
  console.log(`
✅ Seed concluído!
 
Próximos passos para testar:
  1. GET  /api/campeonatos                  → lista os 3 campeonatos
  2. POST /api/campeonatos/:id/gerar-partidas → gera as partidas
  3. GET  /api/campeonatos/:id/partidas     → vê as partidas geradas
  4. POST /api/partidas/:id/resultado       → registra um placar
  5. GET  /api/campeonatos/:id/tabela       → vê a classificação
  `);
}
 
main()
  .catch((e) => { console.error("❌ Erro no seed:", e); process.exit(1); })
  .finally(() => prisma.$disconnect());