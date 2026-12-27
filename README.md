# Krikbuzz Live

A real-time cricket match centre with a live scoreboard, ball-by-ball feed, over predictions, fan chat and "Ask the match".

**Live demo:** https://krikbuzz-jefp.onrender.com/

## Demo admin (for evaluation)

- **Email:** `admin@krikbuzz.live`
- **Password:** `anant@admin`

This account exists only for this assessment. Fans can create their own accounts with Sign up.

To test the admin-only endpoint:

1. `POST /api/auth/login` with the email and password above.
2. Send `POST /api/matches/demo/simulate` with `Authorization: Bearer <token>`. An empty body bowls one ball; `{"action":"pause"}`, `resume` and `restart` also work.

## Features

- Live score over WebSockets, with missed balls replayed after reconnecting
- Predict the runs in the next over (0-5, 6-10, 11+): 10 points exact, 3 adjacent
- Moderated fan chat, limited to 5 messages per 10 seconds
- AI commentary and questions answered from stored match data
- Fan and admin roles, light and dark themes, wicket alerts

## Tech stack

React, Vite, Fastify, WebSocket (`ws`), PostgreSQL, Prisma, Redis (optional), Gemini or Groq.

```
apps/web         React client
apps/server      API, WebSocket hub, match simulator
packages/shared  Scoring rules used by both
```

## Run locally

Requires Node.js 20+ and Docker.

1. Copy `.env.example` to `.env` and fill in the values.
2. Create `apps/server/.env` containing only `DATABASE_URL`.
3. Run:

```bash
docker compose up -d postgres
npm install
npm run build -w @krikbuzz/shared
npm run prisma:generate -w @krikbuzz/server
npm run prisma:migrate -w @krikbuzz/server
npm run build -w @krikbuzz/web
npm run build -w @krikbuzz/server
npm start -w @krikbuzz/server
```

Open http://localhost:8080.

## Environment variables

| Name | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection (Supabase: session pooler, port 5432) |
| `JWT_SECRET` | Random string, 32+ characters |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin account created on startup |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL` | `gemini`, `groq` or `none` |
| `REDIS_URL` | Only needed for more than one server instance |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Wicket alerts |
| `NODE_ENV`, `PORT` | `production` when deployed; default port 8080 |

## API

| Method | Path |
|---|---|
| GET | `/api/health` |
| POST | `/api/auth/signup`, `/api/auth/login` |
| GET | `/api/matches`, `/api/matches/:id/balls?since=<seq>` |
| GET | `/api/matches/:id/leaderboard` |
| POST | `/api/matches/:id/predictions`, `/api/matches/:id/chat`, `/api/matches/:id/ask` |
| POST | `/api/matches/:id/simulate` (admin only) |
| WS | `/ws?matchId=demo&since=<seq>` |

## Tests

Use a local database, not the live one. One test needs Redis on port 6380.

```bash
docker run -d -p 6380:6379 redis:7-alpine
npm test -w @krikbuzz/server -- --no-file-parallelism
npx tsx apps/server/scripts/loadtest.ts http://127.0.0.1:8080
```

## Known limitations

- Over 1 of the first innings in a new match cycle cannot be predicted.
- Wicket alerts are not yet confirmed working on the live deployment.

See [WALKTHROUGH.md](WALKTHROUGH.md) for design decisions.
