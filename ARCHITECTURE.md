# Architecture

```
React client ── REST /api ──┐
             ── WebSocket ──┤ Fastify server ── PostgreSQL
                            │   ├─ match simulator
                            │   └─ Gemini / Groq
                            └── Redis pub/sub (optional, for 2+ instances)
```

## Ball flow
1. The simulator saves a ball with the next sequence number.
2. The server broadcasts it to every client watching the match.
3. AI commentary follows as a separate message, so it never delays the ball.

A database advisory lock ensures only one instance runs the simulator.

## Reconnecting
The client sends its last `seq`. The server queues new live balls, sends the missed ones from the database in order, then sends the queue without duplicates.

## Predictions
A prediction locks at the first delivery of its over. Row locks stop late requests, and a unique constraint allows one prediction per fan per over.

## AI safety
The model only identifies what a question asks. The server reads the figures from stored data and writes the answer, and refuses questions the data cannot answer.

## Scaling limits
At very large audiences, chat fan-out, per-server connection memory and reconnect storms are the main risks.
