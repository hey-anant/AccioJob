# Krikbuzz Live

A real-time cricket match centre that works on mobile and desktop. A live demo match runs automatically every 2.5 seconds with live scores, over predictions, fan chat, and safe AI commentary.

---

## What Is Inside

| Folder | What It Does |
| --- | --- |
| `packages/shared` | Pure cricket scoring rules, over math, and fictional team rosters |
| `apps/server` | Fastify API, WebSocket live hub, match simulator, AI guards, and tests |
| `apps/web` | React + Tailwind UI ("Floodlight" dark/light mode), PWA, and WebSocket client |

### Main Features
- **Live Score & Over Rail**: Big tabular score numbers, 6-ball over slots, extra pips (wide / no-ball), boundary sweep, and wicket flash.
- **Momentum Worm**: Runs-per-over chart. Tap any over point to jump straight to that over in the feed.
- **Over Predictions & Leaderboard**: Guess runs in the next over (`0-5`, `6-10`, `11+`). Locks as soon as the first ball of that over arrives.
- **Moderated Fan Chat**: Max 5 messages per 10 seconds per user. Blocks abuse in English, Hindi, and Hinglish.
- **Safe Free AI**: Uses only free-tier Gemini or Groq models (or works with zero AI keys using built-in templates). AI never invents scores or numbers.

---

## Quick Start

### 1. Create your `.env` file
```bash
cp .env.example .env
```
Open `.env` and set strong values for `JWT_SECRET` and `ADMIN_PASSWORD`.
If you want AI enabled, set:
- `AI_PROVIDER=gemini` (or `groq`, or `none`)
- `AI_MODEL=gemini-3.5-flash-lite` (only free-tier models are allowed)
- `AI_API_KEY=<your key>`

### 2. Start PostgreSQL and Redis
```bash
# If your Docker CLI uses desktop-linux context, add DOCKER_HOST=unix:///var/run/docker.sock
DOCKER_HOST=unix:///var/run/docker.sock docker compose up -d postgres redis --wait
```

### 3. Install, Migrate, Build & Run
```bash
npm install
npm run prisma:generate
DATABASE_URL=postgresql://krikbuzz:krikbuzz@localhost:5433/krikbuzz?schema=public npx prisma migrate deploy --schema=apps/server/prisma/schema.prisma
npm run build
npm start
```
Open `http://localhost:8080`.

---

## Run Two Instances With Docker (Scale Test)

Runs 2 app servers behind Nginx, sharing live events and chat limits through Redis:
```bash
DOCKER_HOST=unix:///var/run/docker.sock docker compose --profile scale up -d --build
```

---

## Run Tests

```bash
# Unit tests (no database needed)
npm run test:unit

# All unit + API contract tests (needs Postgres & Redis running)
npm test

# 50-client WebSocket load test (against running server on port 8080)
npm run loadtest
```

---

## Security & Before Pushing to GitHub

- **`.env` is gitignored** — your API keys, `JWT_SECRET`, and `ADMIN_PASSWORD` never get committed.
- **Never paste real keys** into `.env.example`, `docker-compose.yml`, or source files.
- **Gemini API key** is sent in the `x-goog-api-key` header (not in URLs) and redacted from server logs.
- **Production guard**: when `NODE_ENV=production`, the server refuses to start with weak or placeholder `JWT_SECRET` values.
