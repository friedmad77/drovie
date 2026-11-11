## GraphQL Migration Plan (Plex Request)

### Status quo (today)

- **API style**: REST (Express routers mounted under `/api/*`)
- **GraphQL**: **Not implemented** as an application API (no `/graphql` endpoint, no schema/resolvers, no GraphQL client)
- **Why `graphql` may appear in dependencies**: it can be pulled in as a **dev-only transitive dependency** (e.g. `msw`), not because the app uses GraphQL.

### Goal

Adopt GraphQL to reduce REST endpoint sprawl and improve page composition (fewer request waterfalls), while keeping protocols that don’t fit GraphQL as-is (SSE/webhooks/proxy/download).

### Non-goals

- Do **not** force everything into GraphQL.
- Do **not** remove REST endpoints immediately.
- Do **not** replace streaming/webhook workloads with GraphQL.

---

## Hybrid-by-design: what should stay REST

These are better kept as REST/SSE for correctness and operational simplicity:

- **SSE**: `GET /api/sse/events` (and related stats/test endpoints)
- **Webhooks**: `POST /api/webhooks/*`
- **Image proxy / binary-ish responses**: `GET /api/plex/proxy-image`, `GET /api/plex/proxy-thumb`
- **Downloads**: download-style endpoints (e.g., torrent download proxies)
- **Long-running operations with polling/logs**: bulk operations can stay REST initially; optionally add GraphQL “read wrappers” later.

Rationale: GraphQL excels at typed CRUD and composed reads. SSE/webhooks/proxy/downloads are not a natural fit and often become harder to secure/operate if forced into GraphQL.

---

## Phase 0: Prerequisites and guardrails (before migrating any feature)

### Backend (GraphQL server foundations)

- **Mount endpoint**: `POST /api/graphql` (keep existing REST paths)
- **Context**: per-request context containing:
  - authenticated user (from existing JWT middleware logic)
  - DB pool / transaction helpers
  - service layer (reuse existing code, do not rewrite)
- **AuthZ**:
  - standard helpers like `requireAuth()`, `requireAdmin()`
  - consistent error shape for “not authorized”
- **Performance protections**:
  - query depth limit
  - query complexity/cost limit
  - request timeout
  - input size limits (especially for bulk mutations)
- **N+1 prevention**:
  - DataLoader for common “by id” fetches (users, requests, settings, etc.)
- **Observability**:
  - log operationName + elapsed time + top-level fields
  - error logging without leaking secrets

### Frontend (client foundations)

- Choose a small client:
  - `graphql-request` (simple, minimal) OR
  - `urql` (cache + normalized patterns if desired)
- Add a single `graphqlClient` wrapper that:
  - sends the auth token like REST does today
  - handles 401/403 similar to the current `apiClient`
- Add GraphQL **codegen** for type-safe operations:
  - schema → typed query/mutation hooks or typed documents

Deliverable for this phase: GraphQL endpoint deployed, but **not used** by the app yet.

---

## Phase 1: First migration target — Admin Settings (high ROI, contained scope)

Why first:

- Admin-only, limited user population
- Current UI is “composed” and benefits from shaped responses and typed metadata
- Lower risk than core request flows

### Proposed schema surface

**Queries**

- `settings(sectionId?: SettingsSectionId, keys?: [String!]): [Setting!]!`
- `settingsSections: [SettingsSection!]!` (optional; used to drive UI navigation/metadata)

**Mutations**

- `updateSettings(input: [SettingUpdateInput!]!): UpdateSettingsPayload!`

### What to keep REST initially (even if Settings moves to GraphQL)

Keep specialized “actions” as REST until you explicitly model them:

- cache clear/stats
- email test endpoints
- scheduler check endpoints
- resend template sync/test endpoints

Later you can expose these as explicit, named mutations (not generic “doThing”).

### Success criteria

- Settings UI reads settings via GraphQL
- Saving settings uses GraphQL mutation
- Existing REST `/api/settings` remains functional for rollback

---

## Phase 2: “Composed reads” — Movie detail / TV detail pages

Why:

- These pages naturally fan out into multiple REST calls (details, credits, videos, watch status, request state, blocked status, recommendations)
- GraphQL excels at delivering a view model in one request

### Proposed schema surface (example)

- `moviePage(tmdbId: Int!): MoviePage!`
  - `movie` (details)
  - `credits`
  - `videos`
  - `extras`
  - `watchStatus`
  - `blockedStatus`
  - `existingRequest` (if any)
  - `availabilityStatus` (if appropriate)

Implementation guidance:

- Reuse existing TMDB + caching services from REST handlers
- Add DataLoader/batching for request/user lookups

### Success criteria

- Movie detail loads with 1 GraphQL request (plus images)
- Same data correctness as REST

---

## Phase 3: Core CRUD — Requests (writes via mutations)

Why:

- Requests are central to the product
- Mutations provide a clean contract and reduce bespoke REST endpoints

### Proposed schema surface

**Queries**

- `requests(filter, paging, sort): RequestsConnection!`
- `request(id: ID!): Request`

**Mutations**

- `createMovieRequest(input): Request!`
- `updateMovieRequestStatus(id, status, rejectionReason?): Request!`
- `updateMovieRequestNotes(id, notes): Request!`
- `deleteMovieRequest(id): DeletePayload!` (admin)

Mirror these for TV requests as needed.

### Success criteria

- Main request flows no longer depend on `/api/movie-requests` for reads/writes
- REST endpoints remain as fallback during rollout

---

## Phase 4: Lists / browse / discover consolidation

Why:

- Lists + list items + embedded TMDB data are a strong fit for GraphQL’s shaped responses

### Proposed schema surface

- `lists(filter, paging): ListsConnection!`
- `list(id): List`
- `listItems(listId, paging, sort): ListItemsConnection!`

Keep “sync” endpoints REST initially, then migrate to explicit mutations once stabilized.

---

## Phase 5: Hardening, rollout, and deprecations

### Hardening

- persisted queries (optional)
- stricter cost controls (per role)
- caching policies (server-side field caching where safe)
- better error handling and user-facing messages

### Rollout strategy

- ship in small increments; keep REST working throughout
- add feature flags at the client (use GraphQL per-page)
- measure: request count, TTFB, error rates, DB query count

### Deprecation strategy

- only deprecate REST endpoints after:
  - feature parity is proven
  - logs confirm no external integrations rely on them
  - rollback path exists

---

## Recommended sequencing (fastest ROI)

1. Add GraphQL server + codegen + authz + query limits (no app usage yet)
2. Migrate Settings reads/writes
3. Migrate Movie detail composed read
4. Migrate Requests CRUD (mutations)
5. Migrate Lists/browse/discover

