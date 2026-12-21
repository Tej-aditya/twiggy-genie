# Architecture — Twiggy Genie

## System Overview

```mermaid
flowchart LR
    U["User Browser (Genie Web App)"] -->|HTTPS / Streaming| CHAT["POST /api/chat (Gemini 2.5 Flash)"]
    EXT["External MCP Clients (Claude, Cursor, Eval Harness)"] -->|Streamable HTTP + Bearer Token| MCP["/mcp (McpServer)"]
    CHAT --> COMM["Commerce & Guardrails Core (src/lib/commerce.ts)"]
    MCP --> COMM
    REST["Commerce REST API (/api/commerce/*)"] --> COMM
    COMM --> GUARD["Code Guardrails (src/lib/guardrails.ts)"]
    COMM --> DB[(Prisma / SQLite or Postgres)]
```

---

## Data Model
- **User:** Stores credentials, city/lat/lng, diet (`veg | jain | eggetarian | nonveg`), allergens JSON array, budget, and unique Bearer `token`.
- **Restaurant:** 120 kitchens across 6 cities with coordinates, cuisines, `isOpen`, `avgPrepTime`, and `isPureVeg`.
- **Dish:** 3,000 dishes linked to restaurants with `dietType`, `isJainFriendly`, `spiceLevel`, `allergens`, `price`, and `prepTime`.
- **CartItem:** Per-user isolated cart enforcing single-restaurant orders.
- **OrderPreview:** Stores `confirmationId`, `cartHash` (SHA-256), `requiresHighValueConfirm`, `expiresAt`, and `used` flag.
- **Order:** Tracks lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (or `CANCELLED`).

---

## Key Design Decisions & Trade-offs

### 1. Why `confirmationId` Lives in Code (Not Just Prompts)
An LLM can hallucinate confirmation or be tricked by prompt injection in restaurant descriptions. By requiring `preview_order` to persist a short-lived `OrderPreview` row with a **SHA-256 `cartHash`** and requiring `place_order` to validate `(userId, confirmationId, !used, !expired, cartHash === currentCartHash)`, an order can **never** be placed without a matching preview snapshot.

### 2. Code-Level Guardrails vs. Prompt Guardrails
Diet checks (`isDishAllowedForDiet`), allergen checks (`findAllergenConflict`), closed-restaurant checks, and the `> ₹2,000` high-value confirmation check all execute inside `src/lib/commerce.ts` before any database mutation. Restaurant descriptions are also sanitized via `sanitizeUntrustedText` before reaching the LLM.

### 3. Single Shared Commerce Core
Both `/mcp` (for external MCP clients and automated hidden tests) and `/api/chat` (for the Genie web UI) invoke the exact same functions in `src/lib/commerce.ts`, guaranteeing zero behavioral drift between external assistants and Twiggy's own chat.
