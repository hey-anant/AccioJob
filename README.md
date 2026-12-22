# Krikbuzz Live — Floodlight Match Centre

Mobile-first, real-time cricket match centre built with React, TypeScript, Tailwind CSS, Fastify, WebSockets (`ws`), PostgreSQL (Prisma), Redis, and grounded AI guards.

## Architecture

```
                     ┌────────────────────────┐
                     │   Browser / PWA Client │
                     │ React + Zustand + WS   │
                     └───────────┬────────────┘
                                 │ HTTP /api/* + WS /ws
                     ┌───────────▼────────────┐
                     │  Nginx Load Balancer   │ (in multi-instance Docker Compose)
                     └─────┬────────────┬─────┘
                           │            │
            ┌──────────────▼──┐      ┌──▼──────────────┐
            │ Fastify App #1  │      │ Fastify App #2  │
            │ (Advisory Lock  │      │ (Hot Standby    │
            │  Simulator)     │      │  Simulator)     │
            └──────┬───────┬──┘      └──┬───────┬──────┘
                   │       │            │       │
                   │   ┌───▼────────────▼───┐   │
                   │   │   Redis Pub/Sub    │   │
                   │   │  & Sliding Window  │   │
                   │   └────────────────────┘   │
                   │                            │
            ┌──────▼────────────────────────────▼──────┐
            │       PostgreSQL (Prisma + Row Locks)    │
            │ users · matches · balls · predictions ·  │
            │ chat_messages · summaries                │
            └──────────────────────────────────────────┘
```

## Features

- **Floodlight Design System**: Night-stadium dark mode (`#0B1020`, `#141B30`, `#C8F135`, `#FF5D5D`, `#8B7CFF`) + WCAG AA light mode (`#F6F4EC`, `#FFFFFF`, `#3F6212`), `Barlow Condensed` tabular score numerals, `Inter` UI typography, 44px touch targets, `aria-live="polite"` ball announcements, and `prefers-reduced-motion` support.
- **Signature Over Rail & Momentum Worm**: 6-ball rail with wide/no-ball pips, boundary light sweep, coral wicket flash, and clickable/keyboard-navigable runs-per-over worm that jumps to any over in the feed without yanking scroll position.
- **Continuous Match Simulator**: Runs a 5-over-per-innings fictional match (`demo`: Mumbai Mariners vs Bengaluru Blazers) on a 2.5s cadence with PostgreSQL session advisory lock (`pg_try_advisory_lock`) so only one instance runs the loop, looping forever across incrementing `cycle` numbers while `seq` never resets.
- **Transactional Over Predictions & Live Leaderboard**: One-tap prediction (`0-5`, `6-10`, `11+`) for the next over, enforced inside the same `SELECT ... FOR UPDATE` row-locked transaction as ball generation so late requests cannot slip in once the first delivery (even a wide or no-ball) lands.
- **Moderated Live Chat**: 5 messages per 10 seconds sliding-window rate limit (in-memory or Redis Lua script), LLM moderation with 2-second timeout fallback to English/Hindi/Hinglish word-list filter, and HTML output escaping.
- **Grounded AI (with No-LLM Fallback)**:
  - **Commentary**: Published separately (`type: "commentary"`) after `type: "ball"`, batched, cached by delivery signature, verified for numbers/names against that ball's data, with template fallback.
  - **Ask the Match**: LLM maps only to 10 fixed Zod-validated intents; server computes answers from PostgreSQL for the current cycle using deterministic templates.
  - **Innings Summary**: 3 highlights computed in code, optionally phrased by LLM and verified against exact numbers/names.
- **Bonuses**: Installable PWA with offline cached scorecard & timestamp, opt-in Web Push wicket alerts, and Web Speech API voice Ask (hidden where unsupported).

## Quick Start (Local Development)

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL and Redis:
   ```bash
   docker compose up -d postgres redis --wait
   ```
3. Install dependencies, generate Prisma client, and run migrations:
   ```bash
   npm install
   npm run prisma:generate
   DATABASE_URL=postgresql://krikbuzz:krikbuzz@localhost:5433/krikbuzz?schema=public npx prisma migrate deploy --schema=apps/server/prisma/schema.prisma
   ```
4. Build and start the single-origin server (serves web app, `/api`, and `/ws` on port `8080`):
   ```bash
   npm run build
   npm start
   ```

## Environment Variables (`.env.example`)

| Variable | Description |
| --- | --- |
| `PORT` | HTTP/WS port (`8080`) |
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Optional Redis URL; enables cross-instance pub/sub and Redis sliding-window rate limits |
| `JWT_SECRET` | Secret for signing expiring JWT bearer tokens |
| `JWT_EXPIRES_IN` | Token lifetime (e.g. `7d`) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | Seeded admin account for `/api/matches/:id/simulate` |
| `AI_PROVIDER` | `gemini`, `groq`, or `none` |
| `AI_MODEL` | Free-tier model ID (defaults to `gemini-3.5-flash-lite` or `llama-3.1-8b-instant`; paid models are blocked and fall back to the free default) |
| `AI_API_KEY` | Provider API key; if omitted or empty, system falls back cleanly to deterministic no-LLM behavior |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Optional static VAPID keys for Web Push wicket notifications |

## Multi-Instance Proof (Docker Compose)

To prove two application instances share the same match via PostgreSQL advisory lock + Redis pub/sub + Redis rate limits behind Nginx on `http://localhost:8080`:

```bash
docker compose --profile scale up --build
```

## Tests & Load Verification

```bash
# Unit tests (pure scoring, rate limit, moderation, AI guards)
npm run test:unit

# Full unit + contract test suite (requires PostgreSQL & Redis running)
npm test

# 50-client WebSocket load test + forced disconnect & replay (against running server)
npm run loadtest
```

## Stated Assumptions & Decisions

- **5-over demo match format**: Each innings in the seeded `demo` match runs 5 overs (30 legal balls) so a full 2-innings cycle completes in ~2.5–3 minutes, allowing live viewers and evaluators to observe innings transitions, targets, summaries, and cycle resets without waiting hours.
- **Same-origin single container**: Fastify serves the built Vite SPA (`apps/web/dist`), REST endpoints (`/api/*`), and WebSocket server (`/ws`) on one port so there are no CORS or mixed-origin issues in deployment.
- **Strict prediction target**: While over `N` is in progress (or over `5` of innings 1 is in progress), only the next upcoming over (`openOver`) is open for prediction, locking atomically on the first delivery of that over.
