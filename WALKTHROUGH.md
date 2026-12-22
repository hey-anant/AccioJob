# Engineering Walkthrough — Krikbuzz Live

## 1. Zero-Gap Reconnect Replay

Realtime cricket feeds fail when a client reconnects while a ball is in flight between the initial database read and the socket subscription.

### Server Protocol (`apps/server/src/ws.ts`)
1. **Subscribe first & buffer**: When a client opens `/ws?matchId=<id>&since=<seq>`, `WsHub` immediately inserts the client into `clientsByMatch` with `replaying = true` and an empty per-client `buffer`. Any live ball broadcast while the DB query runs is appended to `client.buffer` rather than sent directly.
2. **Query missed history**: The server executes `SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC` (never silently paginated).
3. **Replay missed balls**: Each historical row is sent in order with `client.lastSentSeq = row.seq`.
4. **Deduplicated buffer flush**: Before flipping `client.replaying = false`, the server drains `client.buffer`, skipping any buffered frame whose `seq <= client.lastSentSeq`. Because the Node.js event loop runs this synchronous drain without yielding, no frame can slip in between the end of the drain and `replaying = false`.
5. **Backpressure & heartbeats**: Each socket is pinged every 15s (unresponsive sockets are terminated), and any slow consumer whose `ws.bufferedAmount` exceeds 1 MiB is closed (`1008`) so one stalled client cannot OOM the process.

### Client Protocol (`apps/web/src/lib/wsClient.ts` & `useMatchStore.ts`)
- On initial load, the client fetches `GET /api/matches/demo/state` (receiving current-cycle snapshot, recent balls, and `lastSeq`) so it never replays old cycles on cold boot.
- On WebSocket connect, it passes `?since=<lastSeq>`.
- Duplicate frames (`seq <= lastSeq`) are ignored idempotently.
- Sequence gaps (`msg.seq > lastSeq + 1`) trigger an immediate `GET /api/matches/:id/balls?since=<lastSeq>` backfill.
- Disconnects reconnect with exponential backoff + random jitter (`min(15s, 500ms * 2^attempt) + random(0..400ms)`).

---

## 2. Preventing Invented Statistics in AI Features

LLMs are treated as **untrusted text transformers**, never as a source of truth for numbers or match state.

1. **Ball Commentary (`apps/server/src/ai/commentary.ts`)**:
   - The raw ball (`type: "ball"`) is published immediately; commentary (`type: "commentary"`, `ballSeq`) arrives asynchronously.
   - `verifyCommentaryLine` extracts every integer in the candidate text and rejects the line if any number is not in `{runsOffBat, extraRuns, runsOffBat + extraRuns, over, over - 1, ballInOver}`.
   - It scans against the full team rosters and rejects any line mentioning a player not involved in that specific delivery.
   - On rejection or provider timeout/failure, `buildTemplateCommentary` supplies a deterministic fact-only line.

2. **Ask the Match (`apps/server/src/ai/ask.ts`)**:
   - The model never writes SQL and never sees raw prompt instructions as trusted commands. It only classifies the untrusted question into one of 10 fixed intents (`top_scorer`, `best_bowler`, `current_score`, `run_rate`, `target`, `required_rate`, `player_stats`, `partnership`, `last_wicket`, `over_summary`, or `unknown`), validated via a strict Zod discriminated union (`askIntentSchema`).
   - The server queries `balls` for the **current `cycle`**, runs the pure `@krikbuzz/shared` scoring reducer (`computeMatchState`), and formats the answer from deterministic templates.
   - Missing data (e.g., asking for target in innings 1, or last wicket before a wicket falls) or `unknown` intents return `"The current match data cannot answer that question."`

3. **Innings Summary (`apps/server/src/ai/summary.ts`)**:
   - `computeInningsHighlights` computes 3 factual bullet strings in TypeScript from `MatchSnapshot`.
   - When an LLM rephrases them, `verifySummaryText` checks that every number in the output exists in the computed highlights and no unmentioned player name was introduced; otherwise the template is used.

---

## 3. What Breaks First at 100,000 Concurrent Fans (and Fixes)

### A. Chat Fan-Out (`message rate × audience`)
- **Failure**: If 100,000 fans send even 200 chat messages/sec globally, broadcasting every chat message to 100,000 sockets produces **20,000,000 WebSocket frames/sec**, saturating CPU serialization, Redis pub/sub, and NIC egress before any ball updates get through.
- **Fix**:
  1. Separate the critical **scoring/ball stream** from **chat fan-out** (different channels/priorities).
  2. Shard chat into match rooms or regional chat shards (e.g. 500–2,000 fans per room), or batch/sample chat messages into 250–500ms server-side digest frames (`type: "chat_batch"`) capped at e.g. 10 messages/sec per room.

### B. Connection Memory & Bandwidth on One Node
- **Failure**: 100,000 TLS + WebSocket connections on a single Node.js process consume ~3–6 GB RAM in kernel socket buffers + V8 `WebSocket` objects + per-client timers, and a single event loop spends tens of milliseconds just iterating `Set.forEach` per broadcast. Ephemeral port limits (~64k outbound connections to upstream) also hit proxy/LB limits.
- **Fix**:
  1. Terminate TLS and fan out WebSockets across **horizontally scaled stateless WS gateway pods** (e.g. 10–20 instances of 5k–10k connections each behind L4/L7 load balancers), or use C++/Rust edge fan-out (e.g. uWebSockets / Centrifugo / Cloudflare Durable Objects).
  2. Serialize payloads once per event (already implemented) and use binary/compact frames or permessage-deflate carefully (disabled when CPU-bound).

### C. Reconnect Storms on PostgreSQL
- **Failure**: If a brief network blip or deploy disconnects 100,000 clients simultaneously, all 100,000 reconnect at once (`GET /api/matches/demo/state` + `/ws?since=...`), firing 100,000 concurrent `SELECT * FROM balls` queries that exhaust PostgreSQL's `max_connections` and CPU.
- **Fix**:
  1. Client **exponential backoff with jitter** (already implemented in `wsClient.ts`) spreads reconnect load over time.
  2. Serve `/state` and recent `since` replays from an **in-memory / Redis ring buffer** of the current cycle's balls (plus CDN caching for `/state` with 1s `s-maxage`), so PostgreSQL is hit **once per ball write**, never 100,000 times on reconnects. Put PgBouncer in front of Postgres for connection pooling.

### D. Leaderboard Recalculation
- **Failure**: Running `SELECT ... FROM predictions JOIN users` across tens of thousands of fans after every over (and pushing the full list to 100,000 clients) creates heavy DB aggregation load and multi-megabyte WebSocket payloads.
- **Fix**:
  1. Maintain the cycle leaderboard in a **Redis Sorted Set** (`ZINCRBY leaderboard:<matchId>:<cycle> <points> <userId>`) updated incrementally as each over is scored.
  2. Broadcast only the **Top 10 / Top 20** leaderboard slice over WebSocket, and let individual fans query their own rank lazily via `ZREVRANK` / `ZSCORE`.
