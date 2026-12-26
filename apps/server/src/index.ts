import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { prisma } from './db.js';
import { seedDatabase } from './seed.js';

async function main() {
  const config = loadConfig();
  await prisma.$connect();
  await seedDatabase(config);

  const { app } = await buildApp(config, { startSimulator: true });
  await app.listen({ port: config.port, host: '0.0.0.0' });
  app.log.info(`Krikbuzz Live server listening on 0.0.0.0:${config.port}`);

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
