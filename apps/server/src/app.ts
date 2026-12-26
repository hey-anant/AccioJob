import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { CommentaryService } from './ai/commentary.js';
import { createAiProvider, type AiProvider } from './ai/provider.js';
import { generateAndPublishInningsSummary } from './ai/summary.js';
import { assertSafeProductionSecrets, type AppConfig } from './config.js';
import { PushNotificationService, registerPushRoutes } from './push.js';
import {
  InMemorySlidingWindowLimiter,
  RedisSlidingWindowLimiter,
  type SlidingWindowLimiter,
} from './rateLimit.js';
import { InMemoryEventBus, type RealtimeBus } from './realtimeBus.js';
import { RedisRealtimeBus } from './redisBus.js';
import { registerAskRoutes } from './routes/ask.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerChatRoutes } from './routes/chat.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerMatchRoutes } from './routes/matches.js';
import {
  getMatchLeaderboard,
  registerPredictionRoutes,
  scoreOverPredictions,
} from './routes/predictions.js';
import { LOGGER_REDACT_PATHS, registerSecurityMiddleware } from './security.js';
import { SimulatorService, type StepBallResult } from './simulator.js';
import { WsHub } from './ws.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export type { RealtimeBus } from './realtimeBus.js';

export interface AppContext {
  app: FastifyInstance;
  simulator: SimulatorService;
  wsHub: WsHub;
  bus: RealtimeBus;
  ai: AiProvider;
  limiter: SlidingWindowLimiter;
}

function allowEmptyJsonBody(app: FastifyInstance): void {
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = typeof body === 'string' ? body.trim() : '';
    if (!text) return done(null, undefined);
    try {
      done(null, JSON.parse(text));
    } catch {
      done(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }), undefined);
    }
  });
}

function wireSimulatorBroadcasts(params: {
  simulator: SimulatorService;
  bus: RealtimeBus;
  commentaryService: CommentaryService;
  pushService: PushNotificationService;
  ai: AiProvider;
}): void {
  const { simulator, bus, commentaryService, pushService, ai } = params;

  simulator.on('ball', (result: StepBallResult) => {
    bus.publish({
      matchId: result.ball.matchId,
      seq: result.ball.seq,
      payload: JSON.stringify({ type: 'ball', ...result.ball, serverTs: Date.now() }),
    });

    commentaryService.enqueue(result.ball);
    if (result.ball.isWicket) {
      void pushService.notifyWicket(result.ball).catch(() => {});
    }

    if (result.inningsEnded) {
      void generateAndPublishInningsSummary({
        matchId: result.ball.matchId,
        cycle: result.ball.cycle,
        inningsNumber: result.inningsEnded,
        state: result.state,
        ai,
        bus,
      }).catch(() => {});
    }

    if (result.overCompleted || result.inningsEnded || result.cycleReset) {
      void getMatchLeaderboard(result.ball.matchId, result.ball.cycle)
        .then((leaderboard) => {
          bus.publish({
            matchId: result.ball.matchId,
            payload: JSON.stringify({
              type: 'leaderboard',
              matchId: result.ball.matchId,
              cycle: result.ball.cycle,
              leaderboard,
            }),
          });
        })
        .catch(() => {});
    }
  });

  simulator.on('restart', (evt: { matchId: string; match: { cycle: number }; state: unknown }) => {
    bus.publish({
      matchId: evt.matchId,
      payload: JSON.stringify({ type: 'state', matchId: evt.matchId, match: evt.match, state: evt.state }),
    });
    bus.publish({
      matchId: evt.matchId,
      payload: JSON.stringify({
        type: 'leaderboard',
        matchId: evt.matchId,
        cycle: evt.match.cycle,
        leaderboard: [],
      }),
    });
  });

  simulator.on('match_status', (evt: { matchId: string; match: unknown }) => {
    bus.publish({
      matchId: evt.matchId,
      payload: JSON.stringify({ type: 'match_status', matchId: evt.matchId, match: evt.match }),
    });
  });
}

async function registerStaticWebClient(app: FastifyInstance): Promise<void> {
  const webDistDir = path.resolve(__dirname, '../../web/dist');
  if (!fs.existsSync(webDistDir)) return;

  await app.register(fastifyStatic, { root: webDistDir, prefix: '/', wildcard: false });
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/') || request.url === '/api' || request.url.startsWith('/ws')) {
      return reply.code(404).send({ error: 'Not found' });
    }
    return reply.sendFile('index.html');
  });
}

export async function buildApp(
  config: AppConfig,
  options: {
    startSimulator?: boolean;
    bus?: RealtimeBus;
    ai?: AiProvider;
    limiter?: SlidingWindowLimiter;
  } = {}
): Promise<AppContext> {
  assertSafeProductionSecrets(config);

  const app = Fastify({
    logger:
      config.nodeEnv === 'test'
        ? false
        : { redact: LOGGER_REDACT_PATHS },
  });

  allowEmptyJsonBody(app);
  registerSecurityMiddleware(app, config);
  await app.register(cors, { origin: true, credentials: true });

  let redisBus: RedisRealtimeBus | null = null;
  if (!options.bus && config.redisUrl) {
    redisBus = new RedisRealtimeBus(config.redisUrl);
    await redisBus.connect();
  }

  const bus: RealtimeBus = options.bus ?? redisBus ?? new InMemoryEventBus();
  const ai: AiProvider = options.ai ?? createAiProvider(config);
  const limiter: SlidingWindowLimiter =
    options.limiter ??
    (redisBus ? new RedisSlidingWindowLimiter(redisBus.getClient()) : new InMemorySlidingWindowLimiter());
  const pushService = new PushNotificationService(config);
  const simulator = new SimulatorService(config);
  simulator.setOnOverScored(scoreOverPredictions);
  const commentaryService = new CommentaryService(ai, bus);
  const wsHub = new WsHub(bus);

  wireSimulatorBroadcasts({ simulator, bus, commentaryService, pushService, ai });

  await registerHealthRoutes(app);
  await registerAuthRoutes(app, config, { limiter });
  await registerMatchRoutes(app, config, simulator);
  await registerPredictionRoutes(app, config);
  await registerChatRoutes(app, config, { ai, limiter, bus });
  await registerAskRoutes(app, config, { ai, limiter });
  await registerPushRoutes(app, pushService);
  await registerStaticWebClient(app);

  wsHub.attach(app.server);

  // Open sockets must be closed before the HTTP server can finish closing.
  app.addHook('preClose', async () => {
    await wsHub.close();
  });

  app.addHook('onClose', async () => {
    commentaryService.stop();
    await simulator.stop();
    if (redisBus) await redisBus.close();
  });

  if (options.startSimulator) {
    await simulator.start();
  }

  return { app, simulator, wsHub, bus, ai, limiter };
}
