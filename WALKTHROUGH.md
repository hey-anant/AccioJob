# How Krikbuzz Live Works (Simple Guide)

## 1. Zero-Gap Reconnect Replay

When a fan's internet drops and reconnects, they should not miss a single ball or see duplicates.

**How the server (`apps/server/src/ws.ts`) handles it:**
1. **Subscribe first**: As soon as a client connects to `/ws?matchId=demo&since=40`, the server puts the socket in a buffer list. Any new ball arriving right now is saved in that socket's buffer.
2. **Fetch missed balls**: The server reads all balls from PostgreSQL with `seq > 40` in order.
3. **Send & flush**: It sends the missed balls first, then flushes the buffer, skipping any ball whose `seq` was already sent.

**How the browser (`apps/web/src/lib/wsClient.ts`) handles it:**
- Remembers `lastSeq` in the store.
- Ignores duplicate balls (`seq <= lastSeq`).
- If a sequence gap is spotted (`seq > lastSeq + 1`), it immediately fetches missing balls via `/api/matches/demo/balls?since=...`.
- Reconnects with exponential backoff + random jitter so everyone doesn't hit the server at the exact same millisecond.

---

## 2. How Fake AI Stats Are Stopped

The AI model is never trusted to do cricket math or write SQL.

- **Ball Commentary (`apps/server/src/ai/commentary.ts`)**:
  - The raw ball (`type: "ball"`) goes out immediately with zero delay.
  - Commentary (`type: "commentary"`) runs in batches and caches identical balls.
  - Every number and player name in the AI text is checked against that single ball. If the AI invents anything, a clean template line is used instead.
- **Ask the Match (`apps/server/src/ai/ask.ts`)**:
  - The AI only picks one of 10 fixed question types (like `top_scorer`, `best_bowler`, `target`), validated by Zod.
  - The server reads the current cycle's balls from PostgreSQL, runs the pure scoring engine, and fills a safe template. If nothing fits, it says the match data cannot answer.
- **Innings Summary (`apps/server/src/ai/summary.ts`)**:
  - 3 facts are calculated in code first. If the AI rewrites them, every number and name is verified against those 3 facts before sending.

---

## 3. What Breaks First at 100,000 Fans (and Fixes)

1. **Chat Broadcast Overload**
   - *Problem*: 100,000 fans receiving every chat message creates millions of frames per second and blocks live ball updates.
   - *Fix*: Split chat into smaller rooms and send bundled chat batches every 250–500ms, keeping ball delivery on its own fast channel.
2. **RAM & Connections on One Server**
   - *Problem*: 100,000 open WebSockets on one Node server use several GBs of RAM and saturate one CPU loop.
   - *Fix*: Run many WebSocket gateway servers behind a load balancer, connected through Redis pub/sub.
3. **Database Storm on Reconnect**
   - *Problem*: If 100,000 phones reconnect at once, 100,000 `SELECT` queries hit PostgreSQL together.
   - *Fix*: Keep the current cycle's balls in a Redis/memory ring buffer so reconnect replays read from Redis, not Postgres, and use PgBouncer + jittered reconnects.
4. **Leaderboard Recalculation**
   - *Problem*: Re-summing every fan's predictions in SQL after every over is slow at 100k users.
   - *Fix*: Store live scores in a Redis Sorted Set (`ZINCRBY`), broadcast only the Top 10–20 over WebSocket, and fetch a fan's own rank on demand.
