# RECLAIM X — Autonomous AI Lost & Found Detective

> **Don't search. Let AI investigate.**

RECLAIM X is an agentic MERN + Gemini Lost & Found investigation and custody platform built for campus environments (seeded with fictional NIAT campus locations). Rather than blindly awarding items on a similarity score or first-come-first-served claims, RECLAIM X uses bounded tool-driven agents, adaptive entropy-reduction questioning, evidence-based contradiction detection, multi-claim ownership arbitration, and atomic single-use custody handover.

## Architecture & Signature Innovations

1. **Autonomous Adaptive Investigation**: Bounded `observe → select action → execute → persist → reassess` orchestrator loop (max 5 steps per trigger). When attributes are missing or candidates overlap, the Investigation Agent picks the non-leading, open-ended question with the highest expected entropy reduction.
2. **Evidence-Based Contradiction Detection**: Vision & Critic agents separate `observed`, `user_reported`, `inferred`, and `unknown` evidence, flagging hard contradictions instead of averaging them away.
3. **Multi-Claim Ownership Arbitration**: Competing claimants never receive priority by submission order or similarity score. Custody locks to `DISPUTED` or `HOLD` until the original finder reviews private proof side-by-side.
4. **Persistent Investigation Memory**: MongoDB-backed durable revision tracking (`evidenceRevision` vs `processedRevision`) with atomic CAS lease acquisition and automatic resumption when new found reports or answers arrive (including reverse report order: `LOST` first → `FOUND` later).
5. **Secure Item Recovery**: The original finder reviews claims and verifies handover. Authoritative `custody` on the `FOUND` report uses optimistic version checks, revokes unredeemed approvals if new claims arrive, stores pickup codes only as HMAC-SHA256 digests, and consumes them atomically.

## Tech Stack

- **Frontend**: React 19, Vite, Tailwind CSS, Framer Motion, Lucide React (`#5B4632`, `#F4D9A0`, `#C8792C`, `#FFF9ED`, `#241C15`)
- **Backend**: Node.js (ES Modules), Express, Mongoose, Zod, Multer (magic-byte verified private media), JWT + bcryptjs, `@google/genai`
- **Database**: MongoDB (with optional `ALLOW_IN_MEMORY_DB=true` dev fallback via `mongodb-memory-server` when local `mongod` is unavailable)

## Setup & Exact Startup Commands

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
Copy `server/.env.example` to `server/.env` and set your local secrets and API keys:
```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/reclaim_x
JWT_SECRET=replace-with-long-random-jwt-secret-min-32-chars
HMAC_SECRET=replace-with-long-random-hmac-secret-min-32-chars
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_EMBEDDING_MODEL=gemini-embedding-001
CLIENT_ORIGIN=http://localhost:5173
CAMPUS_DEFAULT=niat-main
ALLOW_IN_MEMORY_DB=true
```
> **Note**: When `ALLOW_IN_MEMORY_DB=true` and no local MongoDB daemon is running on `27017`, the server automatically boots an isolated in-memory MongoDB instance for local development. Because `npm run seed` runs as a separate CLI process, in-memory data created by `seed.js` does not persist across processes — use a persistent `MONGODB_URI` (local `mongod` or Atlas) when seeding separately, or start the server against your persistent MongoDB instance first.

For Vercel, configure the backend's `MONGODB_URI`, `JWT_SECRET`, `HMAC_SECRET`, `GEMINI_API_KEY`, and `CLIENT_ORIGIN` as environment variables. Set `CLIENT_ORIGIN` to the exact frontend origin (or a comma-separated allowlist of production/preview origins). API requests initialize and reuse the MongoDB connection; private image uploads use MongoDB GridFS, and the persistent investigation worker only starts with the local server.

### Vercel Frontend Deployment
Set the frontend Vercel project's Root Directory to `client`; `client/vercel.json` builds the Vite app to `dist` and rewrites frontend routes to `index.html` for React Router. `client/.env.production` sets `VITE_API_URL` to the deployed Express backend origin; `/api` is appended automatically and duplicate `/api` suffixes are avoided. Vite injects this value at build time. Locally, leave it unset: the existing Vite `/api` proxy continues forwarding to `http://127.0.0.1:5000`. Keeping the frontend configuration scoped under `client/` prevents it from overriding the backend's Vercel build configuration.

All JSON API calls and authenticated private-image fetches use the same API base and bearer token. No cookie-based authentication is required. The backend accepts configured `CLIENT_ORIGIN` origins plus the production frontend origin; add any preview domains to the comma-separated `CLIENT_ORIGIN` allowlist as needed.

### 3. Seed Fictional Demo Data (Persistent MongoDB)
Set `SEED_STUDENT_PASSWORD`, `SEED_FINDER_PASSWORD`, and `SEED_ADMIN_PASSWORD` in `server/.env` before seeding. Use local-only passwords; the seed command refuses to run if any are unset.
```bash
npm run seed
```

### 4. Start Development Servers
Run both API (`http://localhost:5000`) and Vite Frontend (`http://localhost:5173`) concurrently:
```bash
npm run dev
```
Or in two separate terminals:
```bash
npm run dev:server
npm run dev:client
```
The backend watcher restarts the server through an IPC shutdown handshake, waits for the listener, worker and MongoDB connection to close, then starts the replacement process.

### 5. Run Tests & Production Build
```bash
npm test
npm run build
```

## Known Limitations (Hackathon MVP)
- **Gemini API Dependency**: Live multimodal vision extraction and Gemini-phrased reasoning require a valid `GEMINI_API_KEY` in `server/.env`. When unconfigured or unreachable, `analysisStatus.status` is explicitly marked `FAILED` (retryable in the UI), matching falls back to a clearly labeled `lexical-baseline`, and reasoning/arbitration fall back to clearly labeled deterministic policies — AI output is never fabricated.
- **Polling Updates**: Investigation timelines and alerts poll every 3.5–4.5 seconds instead of using WebSockets.
- **Private Media**: Local development stores uploaded photos on disk inside `server/private-uploads/`; Vercel stores new uploads in MongoDB GridFS. Both are served only through the authenticated `/api/media/:id` route.
