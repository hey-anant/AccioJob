import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AppConfig } from './config.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerMatchRoutes } from './routes/matches.js';
import { SimulatorService } from './simulator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface AppContext {
  app: FastifyInstance;
  simulator: SimulatorService;
}

export async function buildApp(
  config: AppConfig,
  options: { startSimulator?: boolean } = {}
): Promise<AppContext> {
  const app = Fastify({
    logger: config.nodeEnv !== 'test',
  });

  // Allow empty body with Content-Type: application/json (e.g. POST /simulate)
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (_req, body, done) => {
      const text = typeof body === 'string' ? body.trim() : '';
      if (!text) {
        done(null, undefined);
        return;
      }
      try {
        done(null, JSON.parse(text));
      } catch (err) {
        done(err as Error, undefined);
      }
    }
  );

  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  const simulator = new SimulatorService(config);

  await registerHealthRoutes(app);
  await registerAuthRoutes(app, config);
  await registerMatchRoutes(app, config, simulator);

  // Serve built frontend static files when present (single-container production mode)
  const webDistDir = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (
        request.url.startsWith('/api/') ||
        request.url === '/api' ||
        request.url.startsWith('/ws')
      ) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  if (options.startSimulator) {
    await simulator.start();
  }

  return { app, simulator };
}
