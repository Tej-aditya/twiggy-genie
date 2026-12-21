# Twiggy Genie — AI Food Ordering over Streamable HTTP MCP

**Twiggy Genie** is a full-stack AI food-delivery platform built for **India AI Open Round 2 (AI Engineer · Build)**. It exposes Twiggy's catalogue, cart, and order lifecycle over a **remote Streamable HTTP MCP server (`/mcp`)** with code-enforced safety guardrails, alongside a streaming **Genie Web App** powered by Google Gemini (`gemini-2.5-flash`) and the Vercel AI SDK.

---

## Key Capabilities

- **M1 · Auth & Dietary Profiles:** Sign up / log in with per-user isolation, city, delivery address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, and default budget.
- **M2 · Commerce API & Simulator:** 120 restaurants across 6 cities and 3,000 dishes with filters (`cuisine`, `vegOnly`, `maxPrice`, `minRating`, `maxEtaMinutes`), distance-based ETA (`prep_time + distance_travel`), closed-restaurant blocking, and simulated order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **M3 · Remote MCP Server (`/mcp`):** Streamable HTTP MCP server (`@modelcontextprotocol/sdk`) with per-user Bearer authentication and all 8 typed tools:
  - `search_restaurants`
  - `get_menu`
  - `add_to_cart`
  - `view_cart`
  - `preview_order` *(generates expiring, cart-hashed `confirmationId`)*
  - `place_order` *(requires valid `confirmationId` from `preview_order`)*
  - `track_order`
  - `cancel_order`
- **M4 · Genie Agent:** Streaming chat (`useChat` + `streamText`) supporting multi-turn edits, clarifying questions when ambiguous, cart previews, and explicit confirmation before ordering.
- **M5 · Code-Enforced Guardrails:**
  - Blocks dishes containing user allergens in `add_to_cart`.
  - Blocks dishes violating user diet (`jain`, `veg`, `eggetarian`, `nonveg`) in `add_to_cart`.
  - Blocks orders from closed restaurants.
  - Requires explicit `confirmHighValue: true` for orders above **₹2,000**.
  - Sanitizes prompt-injection payloads hidden inside restaurant descriptions before returning data to any LLM/MCP client.
- **Good-to-Have & Bonus Features:**
  - **G1:** Expandable real-time tool-call trace in chat.
  - **G2:** Preference memory from past orders injected into agent context.
  - **G3:** Live order tracker polling simulated delivery progress.
  - **Bonus:** Voice ordering (Web Speech API STT + TTS) and Hinglish understanding.

---

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment:**
   Copy `.env.example` to `.env` and add your `GOOGLE_GENERATIVE_AI_API_KEY`:
   ```bash
   cp .env.example .env
   ```
3. **Initialize database & seed 120 restaurants / 3,000 dishes:**
   ```bash
   npx prisma generate
   npx prisma db push
   npx tsx prisma/seed.ts
   ```
4. **Run the dev server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) and sign in with the demo account:
   - **Email:** `demo@twiggy.in`
   - **Password:** `twiggy123`

---

## How to Obtain a Test Token (Automated Eval & MCP Clients)

### 1. Via `POST /api/eval/token`
```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}'
```
Returns:
```json
{
  "token": "twiggy-eval-..."
}
```

### 2. Connect to `/mcp` (Claude Desktop / Cursor / MCP Inspector)
Use `Authorization: Bearer <token>` against `http://localhost:3000/mcp` (or your deployed URL `/mcp`).

---

## Running Evals (`M6`)

With the server running (`npm run dev` or `npm start`), execute:
```bash
npx tsx scripts/eval.ts
```

### Latest Eval Results (`40` official intents from `twiggy_genie_v1/intents.json`)
| Metric | Result |
| :--- | :--- |
| Intents Evaluated | 40 |
| Task Success Rate | **97.5% (39/40)** |
| Constraint Violations | **0** |
| Avg Tool Calls / Task | **5.63** |
| Avg Latency | **85 ms** |
| Est. Cost (MCP-only / Gemini 2.5 Flash) | **$0.0000** (MCP) / **~$0.0004/task** (LLM) |

---

## AI Usage Log
- Used AI coding assistance to scaffold Next.js App Router endpoints, Prisma schema, and Tailwind UI components, while manually verifying MCP Streamable HTTP transport compatibility, code-level guardrail invariants, and `preview_order` → `place_order` confirmation hashing.
