import { WebSocket } from 'ws';

const TARGET_HTTP = (process.env.LOADTEST_URL ?? process.argv[2] ?? 'http://127.0.0.1:8080').replace(/\/$/, '');
const TARGET_WS = TARGET_HTTP.replace(/^http/, 'ws');
const CLIENT_COUNT = Number(process.env.LOADTEST_CLIENTS ?? 50);
const LIVE_BALLS_PHASE1 = Number(process.env.LOADTEST_BALLS_1 ?? 3);
const LIVE_BALLS_PHASE2 = Number(process.env.LOADTEST_BALLS_2 ?? 2);
const DISCONNECT_COUNT = Number(process.env.LOADTEST_DISCONNECT ?? 10);
const MAX_LATENCY_MS = 1000;

interface BallMsg {
  type: string;
  seq?: number;
  serverTs?: number;
  replayed?: boolean;
  createdAt?: string;
}

interface ClientTracker {
  id: number;
  ws: WebSocket;
  seqs: number[];
  latenciesMs: number[];
  disconnected: boolean;
}

function openClient(id: number, since: number): Promise<ClientTracker> {
  return new Promise((resolve, reject) => {
    const tracker: ClientTracker = {
      id,
      ws: new WebSocket(`${TARGET_WS}/ws?matchId=demo&since=${since}`),
      seqs: [],
      latenciesMs: [],
      disconnected: false,
    };

    tracker.ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as BallMsg;
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        tracker.seqs.push(msg.seq);
        if (!msg.replayed && typeof msg.serverTs === 'number') {
          tracker.latenciesMs.push(Date.now() - msg.serverTs);
        }
      }
    });

    tracker.ws.on('open', () => resolve(tracker));
    tracker.ws.on('error', (err) => reject(err));
  });
}

async function waitUntil(
  predicate: () => boolean,
  timeoutMs: number,
  label: string
): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for: ${label}`);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}

function assertStrictlyIncreasingNoDuplicates(seqs: number[], label: string): void {
  for (let i = 1; i < seqs.length; i++) {
    if (seqs[i] !== seqs[i - 1]! + 1) {
      throw new Error(
        `${label}: expected contiguous seqs, got ${seqs[i - 1]} -> ${seqs[i]}`
      );
    }
  }
}

async function main() {
  console.log(`[loadtest] Target: ${TARGET_HTTP} (${CLIENT_COUNT} WS clients)`);
  const healthRes = await fetch(`${TARGET_HTTP}/api/health`);
  if (!healthRes.ok) {
    throw new Error(`Health check failed: ${healthRes.status}`);
  }

  const stateRes = await fetch(`${TARGET_HTTP}/api/matches/demo/state`);
  if (!stateRes.ok) {
    throw new Error(`State check failed: ${stateRes.status}`);
  }
  const stateJson = (await stateRes.json()) as { lastSeq: number };
  const startSeq = stateJson.lastSeq;
  console.log(`[loadtest] Starting from lastSeq=${startSeq}`);

  const clients = await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => openClient(idx, startSeq))
  );
  console.log(`[loadtest] ${clients.length} clients connected`);

  // Phase 1: wait for LIVE_BALLS_PHASE1 balls on all clients
  await waitUntil(
    () => clients.every((c) => c.seqs.length >= LIVE_BALLS_PHASE1),
    LIVE_BALLS_PHASE1 * 4000 + 5000,
    `${LIVE_BALLS_PHASE1} live balls on all ${CLIENT_COUNT} clients`
  );

  // Forced disconnect subset
  const reconnectTargets = clients.slice(0, DISCONNECT_COUNT);
  const pauseSeqs = reconnectTargets.map((c) => c.seqs[c.seqs.length - 1]!);
  for (const c of reconnectTargets) {
    c.disconnected = true;
    c.ws.terminate();
  }
  console.log(
    `[loadtest] Force-disconnected ${DISCONNECT_COUNT} clients; waiting for missed balls...`
  );

  // Wait for steady clients to advance by LIVE_BALLS_PHASE2 more balls
  const steadyTargetCount = LIVE_BALLS_PHASE1 + LIVE_BALLS_PHASE2;
  const steadyClients = clients.slice(DISCONNECT_COUNT);
  await waitUntil(
    () => steadyClients.every((c) => c.seqs.length >= steadyTargetCount),
    LIVE_BALLS_PHASE2 * 4000 + 5000,
    `${steadyTargetCount} balls on steady clients`
  );

  // Reconnect disconnected clients from their last received seq
  console.log(`[loadtest] Reconnecting ${DISCONNECT_COUNT} clients with since=<lastSeq>...`);
  for (let i = 0; i < reconnectTargets.length; i++) {
    const oldTracker = reconnectTargets[i]!;
    const since = pauseSeqs[i]!;
    const fresh = await openClient(oldTracker.id, since);
    // Forward subsequent messages on fresh socket into oldTracker
    let syncedCount = 0;
    const syncIntoOld = () => {
      while (syncedCount < fresh.seqs.length) {
        oldTracker.seqs.push(fresh.seqs[syncedCount]!);
        syncedCount++;
      }
      while (fresh.latenciesMs.length > 0) {
        oldTracker.latenciesMs.push(fresh.latenciesMs.shift()!);
      }
    };
    fresh.ws.on('message', () => syncIntoOld());
    syncIntoOld();
    await waitUntil(
      () => oldTracker.seqs.length >= steadyTargetCount,
      10000,
      `replay catchup for client ${oldTracker.id}`
    );
    oldTracker.ws = fresh.ws;
    oldTracker.disconnected = false;
  }

  // Wait for 1 more live ball across all 50 clients post-reconnect
  const finalTargetCount = steadyTargetCount + 1;
  await waitUntil(
    () => clients.every((c) => c.seqs.length >= finalTargetCount),
    8000,
    `${finalTargetCount} total balls across all ${CLIENT_COUNT} clients`
  );

  // Validate ordering, completeness, and latency
  let maxObservedLatency = 0;
  for (const c of clients) {
    assertStrictlyIncreasingNoDuplicates(c.seqs, `client-${c.id}`);
    if (c.seqs[0] !== startSeq + 1) {
      throw new Error(`client-${c.id}: first seq ${c.seqs[0]} != ${startSeq + 1}`);
    }
    for (const lat of c.latenciesMs) {
      if (lat > maxObservedLatency) maxObservedLatency = lat;
      if (lat > MAX_LATENCY_MS) {
        throw new Error(`client-${c.id}: latency ${lat}ms exceeded ${MAX_LATENCY_MS}ms`);
      }
    }
  }

  for (const c of clients) {
    c.ws.close();
  }

  console.log(
    `[loadtest] PASS: All ${CLIENT_COUNT} clients received ${finalTargetCount}+ balls in strict seq order (including ${DISCONNECT_COUNT} forced disconnect+replay). Max live latency: ${maxObservedLatency}ms`
  );
}

main().catch((err) => {
  console.error('[loadtest] FAIL:', err);
  process.exit(1);
});
