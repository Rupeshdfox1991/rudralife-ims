# Rudralife IMS — Developer Handoff

> A complete onboarding guide for the next engineer to pick up the Rudralife
> Inventory & Rudraksha Lifecycle Management Platform. Read this end-to-end
> before touching code; it consolidates every architectural decision, gotcha,
> and pending item that's been accumulated over the build.

**Last updated:** 2026-06-03
**Code state:** Phase 4c complete (all writers API-backed); Phase 5q+ shipped
**Target stack:** Node 20+, MongoDB 7+, Modern browsers (Chrome / Safari / Firefox)

---

## Table of Contents

1. [What this is](#1-what-this-is)
2. [Architecture at a glance](#2-architecture-at-a-glance)
3. [Local development setup](#3-local-development-setup)
4. [Repo layout](#4-repo-layout)
5. [Authentication & RBAC](#5-authentication--rbac)
6. [Data flow — web ↔ API ↔ MongoDB](#6-data-flow--web--api--mongodb)
7. [API endpoint reference](#7-api-endpoint-reference)
8. [Domain model — the bead lifecycle](#8-domain-model--the-bead-lifecycle)
9. [Demo data + seed scripts](#9-demo-data--seed-scripts)
10. [Recipe — adding a new feature](#10-recipe--adding-a-new-feature)
11. [Production deployment](#11-production-deployment)
12. [Known gotchas](#12-known-gotchas)
13. [Pending backlog](#13-pending-backlog)

---

## 1. What this is

Rudralife IMS is the operations platform for Rudralife (rudralife.com), an
Indian Rudraksha bead business. Every Rudraksha bead the company sells is a
**uniquely identifiable certified asset** — the system tracks its full
lifecycle from raw vendor purchase → visual inspection → RRTL lab certification
→ catalog/pricing → warehousing → exhibition dispatch → on-site sale →
customer feedback → returns and write-offs.

Key product features:
- **Unique barcode per bead** (`RUD<mukhi>M<gradeCode><YYYY><MM><seq>`) — the
  permanent identity. Price is never in the barcode (re-pricing never needs
  re-barcoding).
- **Lot lineage** — raw bulk lots can be split; each child carries
  `sourceLotId` back to the purchased root, so procurement reports always
  reconcile.
- **Recommender-gated bill edits + returns** — every consequential override
  requires a secret code + reason + immutable audit row.
- **Exhibition workflow** — recommenders accept dispatch with a code, sell at
  per-event POS, reconcile at close.
- **Founder-priority RRTL queue** — testing requests raised by the founder
  jump the lab queue with a crown badge.
- **Reports + heuristic AI insights** — 12+ pivots (inventory aging, sales by
  channel/recommender, customer LTV, mukhi affinity, broken products, away
  from Mumbai, etc.).

---

## 2. Architecture at a glance

```
┌─────────────────────┐         HTTPS / cookies         ┌──────────────────────┐
│  Browser (Vite/Web) │ ───────────────────────────────▶│  Fastify API (Node)  │
│  React 19 + TS      │ ◀───────────────────────────────│  TypeScript / tsx    │
│  Tailwind 3         │     JSON, JWT in httpOnly       │  @fastify/jwt        │
│  React Router 7     │     access + refresh cookies    │  Mongoose             │
└─────────┬───────────┘                                 └──────────┬───────────┘
          │ In-memory cache                                         │
          │ (apps/web/src/data/store.ts)                            │
          │ — sync files refresh on boot/login                      │
          ▼                                                          ▼
┌─────────────────────┐                                 ┌──────────────────────┐
│  localStorage       │                                 │  MongoDB             │
│  (legacy fallback)  │                                 │  rudralife db        │
└─────────────────────┘                                 └──────────────────────┘
```

**Why this shape:**
- **Browser cache**: every domain selector and component reads from the same
  in-memory `db.*` collections via `useDb()`. That kept the entire
  local-first selector tree alive when we migrated to MongoDB — only the
  mutators became async; reads stayed synchronous.
- **JWT in httpOnly cookies**: zero tokens ever land in JavaScript, defeating
  the XSS-steal-token attack class. apiClient transparently calls
  `/api/auth/refresh` when the access token expires (15 min).
- **Workspaces monorepo**: `packages/shared` carries the canonical types +
  RBAC; both apps import from it directly. No build step for `@rudralife/shared`
  (Vite + tsx both resolve straight to the TS source).

---

## 3. Local development setup

### Prerequisites

```bash
# macOS via Homebrew
brew install node@20 mongodb-community
brew services start mongodb-community
```

For Linux/WSL: install Node 20+ and MongoDB 7+ via your package manager, then
`sudo systemctl start mongod`.

### First-time setup

```bash
cd ~/Projects/rudralife
npm install                                   # one-time, ~2 min

cp .env.example .env                          # then edit secrets — see §3.3
```

### .env essentials (minimum)

```env
MONGODB_URI=mongodb://localhost:27017/rudralife
JWT_SECRET=<generate via: openssl rand -base64 32>
WEB_ORIGIN=http://localhost:5190
FOUNDER_NAME=Dr. Tanay Seetha
FOUNDER_EMAIL=founder@rudralife.com
FOUNDER_PASSWORD=Rudraksha@2026!Secure
```

Notification provider keys (AiSensy / DoubleTick / SMTP) can stay empty — the
dispatcher falls back to a console-logging mock.

### Seed the database

```bash
cd ~/Projects/rudralife/apps/api
npm run seed:founder                          # first run only
STAFF_PASSWORD=rudralife123 npm run seed:demo # full 6-month demo dataset
```

`seed:demo` is **idempotent** — re-runs wipe transactional collections and
rebuild. The founder password is preserved across runs.

### Run dev servers

```bash
# Terminal 1
cd ~/Projects/rudralife
npm run dev:api                               # API on :4000

# Terminal 2
npm run dev                                   # Web on :5190
```

Browse to **http://localhost:5190** and sign in as
`founder@rudralife.com` / `Rudraksha@2026!Secure`.

### Other useful commands

```bash
# Type-check both apps
npm run typecheck

# Web only
npm --workspace @rudralife/web run typecheck

# API only
npm --workspace @rudralife/api run typecheck

# Production build
npm run build:web                             # → apps/web/dist
npm run build:api                             # → apps/api/dist
```

### Demo credentials cheat-sheet

| Email | Role | Password | Notes |
|---|---|---|---|
| `founder@rudralife.com` | Founder | `Rudraksha@2026!Secure` | Super admin, costs.view, secretCode `0000` |
| `admin@rudralife.com` | Admin | `rudralife123` | All ops, no costs |
| `warehouse@rudralife.com` | Warehouse Manager | `rudralife123` | Store S custodian |
| `store@rudralife.com` | Store Team | `rudralife123` | Procurement |
| `kavita@rudralife.com` | RRTL Lab | `rudralife123` | Lab batch claim/test |
| `yash@rudralife.com` | Recommender | `rudralife123` | secretCode `4321` |
| `saumil@rudralife.com` | Recommender | `rudralife123` | secretCode `8765` |
| `sanjay@rudralife.com` | Accountant | `rudralife123` | POS, bill edit requests |
| `lata@rudralife.com` | Mala Maker | `rudralife123` | Combinations |
| `anil@rudralife.com` | Support | `rudralife123` | Feedback only (no CRM by default) |
| `deepak@rudralife.com` | Inspection Team | `rudralife123` | Visual inspection bay |

Full cheat-sheet (incl. all 7 recommenders + their codes) lives in
`apps/api/src/scripts/seedStaff.ts`.

---

## 4. Repo layout

```
rudralife/
├── apps/
│   ├── api/                  Fastify + Mongoose backend
│   │   ├── src/
│   │   │   ├── index.ts       Boot + plugin registration
│   │   │   ├── db.ts          Mongo connection
│   │   │   ├── config.ts      Env-loaded config
│   │   │   ├── middleware/    requireAuth, requirePerm
│   │   │   ├── models/        24 Mongoose models (see below)
│   │   │   ├── routes/        19 route files (one per resource)
│   │   │   ├── scripts/       Seed + backfill scripts
│   │   │   └── utils/         cookies, passwords, helpers
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   └── web/                  Vite/React frontend
│       ├── index.html         Entry HTML (font links live here)
│       ├── public/            Static assets served at /
│       │   ├── rudralife-logo.png       wordmark
│       │   ├── rudralife-mark.png       bead emblem (favicon)
│       │   ├── login-hero.png           Shiva hero (alt)
│       │   ├── beed-section-bg.png      login bg (current)
│       │   └── title-after-img.png      ornate divider
│       └── src/
│           ├── App.tsx        Routes
│           ├── components/    AppShell, nav, modals, charts
│           │   └── helpContent.tsx       Help Center articles
│           ├── contexts/      AuthContext (login, perms, listeners)
│           ├── data/
│           │   ├── repo.ts    All domain mutators (async, hit API)
│           │   ├── store.ts   In-memory + localStorage cache
│           │   ├── seed.ts    Local-first seed (legacy)
│           │   └── *Sync.ts   14 collection-specific refresh helpers
│           ├── lib/
│           │   ├── apiClient.ts   fetch wrapper + 401-refresh-retry
│           │   ├── selectors.ts   ~80 derived reads
│           │   ├── stateMachine.ts  Bead/lot/combo state metadata
│           │   ├── rbac.ts    Re-export shim → @rudralife/shared/rbac
│           │   ├── types.ts   Re-export shim → @rudralife/shared
│           │   ├── insights.ts heuristic AI insights
│           │   ├── format.ts  inr, dates, indian number words
│           │   ├── barcode.ts barcode/QR/sticker helpers
│           │   ├── cert.ts    RRTL cert card renderer
│           │   ├── search.ts  unified scan/search predicates
│           │   ├── locations.ts Country/state/city cascade data
│           │   └── csv.ts     RFC-4180 parser + downloadCsv
│           └── pages/         One file per top-level route
│
├── packages/
│   └── shared/               Canonical types + RBAC matrix
│       └── src/
│           ├── types.ts       Domain types
│           ├── rbac.ts        Roles → permissions
│           └── index.ts       Barrel
│
├── docker-compose.yml        nginx + api + mongo + redis
├── infra/nginx.conf          Reverse proxy
├── .env                      gitignored
├── .env.example              Copy & edit
├── README.md                 Landing page
├── HANDOFF.md                ← this file
├── PROJECT_REFERENCE.md      Older living reference (dated 2026-05-26 — partial)
└── DEMO_PLAYBOOK.md          Presenter walk-through (current)
```

---

## 5. Authentication & RBAC

### Cookie-based JWT

- **Access token** — `rl_access` httpOnly cookie, ~15 min TTL.
- **Refresh token** — `rl_refresh` httpOnly cookie, ~14 day TTL, rotated on
  every `/api/auth/refresh` call.
- The web's `apiClient` (`apps/web/src/lib/apiClient.ts`) transparently
  intercepts any 401, calls `/api/auth/refresh` once (shared in-flight
  promise so concurrent 401s don't stampede), retries the original request,
  and dispatches `auth:expired` if refresh also fails. AuthContext listens
  for the event and clears React state → user lands on the login screen
  immediately.

### Login flow

1. Web `POST /api/auth/login` with `{ email, password }`.
2. API verifies bcrypt hash, signs both tokens, sets both cookies.
3. AuthContext stashes `{ user, permissions }` in React state.
4. AuthContext fires 14 parallel `refresh*()` calls (one per collection) to
   warm the in-memory cache.
5. UI renders.

### RBAC model

- **9 roles** defined in `packages/shared/src/rbac.ts`.
- **27 named permissions**. Each role gets a curated subset.
- **Per-user overrides**: `User.extraPermissions[]` and
  `User.revokedPermissions[]` add/remove on top of the role grant. Surface
  exposed in the Users page → Manage permissions modal.
- **Effective set** = `(role perms) ∪ extra − revoked`. Computed in
  `routes/auth.ts`'s `/me` endpoint and returned alongside the user.
- **Founder additionalRoles**: the founder also carries
  `additionalRoles: ['recommender']` so he can be picked in recommender
  pickers without changing his primary role. Helpers:
  `userHasRole(u, role)` in `selectors.ts`.

### Permissions reference

| Permission | Granted to |
|---|---|
| `dashboard.view` | everyone |
| `procurement.manage` | founder, admin, warehouse, store_team |
| `inspection.manage` | founder, admin, warehouse, store_team, inspection_team |
| `lab.manage` | founder, admin, lab_team |
| `product.manage` | founder, admin, warehouse, lab_team |
| `inventory.view` | founder, admin, warehouse, store_team, inspection_team, lab_team, mala_maker |
| `inventory.transition` | founder, admin, warehouse, store_team |
| `combination.manage` | founder, admin, warehouse, store_team, lab_team, mala_maker |
| `exhibition.manage` | founder, admin |
| `exhibition.accept` | founder, admin, recommender |
| `exhibition.operate` | founder, admin, recommender, accountant, mala_maker |
| `store.accept` | founder, admin, recommender |
| `store.operate` | founder, admin, recommender, accountant, mala_maker |
| `pos.sell` | founder, admin, recommender, accountant |
| `pos.edit` | founder, admin, accountant |
| `pos.approve` | founder, admin, recommender |
| `reconciliation.manage` | founder, admin, warehouse |
| `reconciliation.approve` | founder |
| `crm.view` | founder, admin (others must be granted via extraPermissions) |
| `crm.manage` | founder, admin |
| `feedback.manage` | founder, admin, recommender, support |
| `reports.view` | founder, admin, warehouse, recommender, accountant |
| `reports.executive` | founder, admin |
| `users.manage` | founder, admin |
| `audit.view` | founder, admin, warehouse |
| `costs.view` | **founder only** (sole vendor-name + purchase-price viewer) |
| `help.view` | everyone |

### Secret codes (3 tiers)

| Where | Used for |
|---|---|
| `User.secretCode` | Walk-in / website / Mumbai HQ sales — recommender approval on bill edits + returns |
| `Exhibition.recommenderCodes[]` | Per-event, per-recommender — accept stock dispatch + approve bill edits at that exhibition |
| `Location.recommenderCodes[]` | Per-store, per-recommender — accept stock at a retail outpost (Delhi today) |

Each rotates independently. Visible to the rotator (super admin) only.

---

## 6. Data flow — web ↔ API ↔ MongoDB

### Boot sequence

```
Browser opens / → AuthProvider mounts
   └─ apiClient.get('/api/auth/me')
        ├─ 200 → setUser + setPermissions + Promise.all(14 refresh*) → render
        └─ 401 → swallow → render Login screen
```

### A typical write

```
UI button click
   └─ repo.someMutator(args)  ← async
        ├─ api.post('/api/some-route', body)
        │     └─ Fastify handler
        │          ├─ requirePerm gate
        │          ├─ Zod-validate body
        │          ├─ Mongoose write(s) + Movement + AuditLog rows
        │          └─ return JSON with the updated doc
        └─ upsertLocal*(updatedDoc)  ← mirrors into in-memory store
              └─ React re-renders affected components
```

The **upsertLocal** pattern is everywhere — server is the source of truth,
the in-memory store is a write-through cache that selectors read from
synchronously.

### Sync files (`apps/web/src/data/*Sync.ts`)

One per collection. Each exports:
- `refresh<Name>()` — fetch from API, hydrate the in-memory store
- `upsertLocal<Name>(doc)` — merge a single doc back in after a mutation
- (sometimes) `removeLocal<Name>(id)` — for deletes

The 14 collections refreshed on every boot/login:
customers, masters (vendors + locations), procurement (batches + lots),
beads (+ certificates + movements + audit), sales, catalog (skus + sizeGrades
+ conversions), combinations, exhibitions (+ expenses), discrepancies,
feedback, dispatches, lab (inspectionRequests + testingRequests + labBatches),
importBatches, users.

---

## 7. API endpoint reference

Total: **~95 endpoints across 19 route files**. Listed by resource. Every
non-auth endpoint requires the access cookie.

### auth (apps/api/src/routes/auth.ts)
| Method | Path | Perm | Notes |
|---|---|---|---|
| POST | `/api/auth/login` | (public) | bcrypt + sign + set cookies |
| POST | `/api/auth/refresh` | (refresh cookie) | rotate both tokens |
| POST | `/api/auth/logout` | (public) | clear cookies |
| GET | `/api/auth/me` | auth | returns `{user, permissions}` |
| POST | `/api/auth/change-password` | auth | self-service rotate |

### users
| Method | Path | Perm |
|---|---|---|
| GET | `/api/users` | `users.manage` |
| POST | `/api/users` | `users.manage` |
| PATCH | `/api/users/:id` | `users.manage` |

### customers
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/api/customers` | `crm.view` | `?contact=` phone/email/name search |
| POST | `/api/customers` | `crm.manage` | 409 with `existingId` on duplicate phone |
| PATCH | `/api/customers/:id` | `crm.manage` | |

### vendors
| Method | Path | Perm |
|---|---|---|
| GET / POST / PATCH / DELETE | `/api/vendors/:id?` | `procurement.manage` |

### locations
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/api/locations` | `inventory.view` | `?includeInactive=1` |
| POST / PATCH | `/api/locations/:id?` | `exhibition.manage` | hand-merge |
| PATCH | `/api/locations/:id/recommender-code` | `exhibition.manage` | per-rec PIN |
| DELETE | `/api/locations/:id` | `reconciliation.approve` | soft delete + gates |

### batches + lots
| Method | Path | Perm |
|---|---|---|
| GET | `/api/batches?expand=lots` | `procurement.manage` |
| POST | `/api/batches` | `procurement.manage` (atomic batch + lots) |
| PATCH | `/api/batches/:id` | `procurement.manage` |
| GET | `/api/lots` | `inventory.view` |
| PATCH | `/api/lots/:id` | `procurement.manage` |

### beads
| Method | Path | Perm |
|---|---|---|
| GET | `/api/beads` | `inventory.view` |
| GET | `/api/beads/:id` | `inventory.view` |
| PATCH | `/api/beads/:id/convert` | `combination.manage` |
| POST | `/api/beads/:id/repack` | `lab.manage` |

### certificates / movements / audit
| Method | Path | Perm |
|---|---|---|
| GET | `/api/certificates` | `inventory.view` |
| GET | `/api/movements` | `inventory.view` |
| GET | `/api/audit` | `audit.view` |

### catalog (skus, sizeGrades, conversions)
| Method | Path | Perm |
|---|---|---|
| GET / POST / PATCH / DELETE | `/api/sizegrades/:id?` | `product.manage` |
| GET / POST / PATCH | `/api/skus/:id?` | `product.manage` |
| GET | `/api/conversions` | `inventory.view` |

### combinations
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/api/combinations` | `inventory.view` | |
| POST | `/api/combinations` | `combination.manage` | custom assembly |
| POST | `/api/combinations/standalone` | `combination.manage` | SKU-driven Bandh |
| POST | `/api/combinations/:id/break` | `combination.manage` | decompose |

### inspection + lab
| Method | Path | Perm |
|---|---|---|
| GET | `/api/inspection-requests` | `inspection.manage` |
| POST | `/api/inspection-requests` | `inspection.manage` |
| POST | `/api/inspection-requests/:lotId/session` | `inspection.manage` |
| GET | `/api/testing-requests` | `lab.manage` |
| POST | `/api/testing-requests` | `inventory.transition` (auto founderPriority for founder) |
| GET | `/api/lab-batches` | `lab.manage` |
| POST | `/api/lab-batches/:id/claim` | `lab.manage` |
| POST | `/api/lab-batches/:id/release` | `lab.manage` |
| POST | `/api/lots/:id/certify` | `lab.manage` |
| POST | `/api/lots/:id/reject-rrtl-beads` | `lab.manage` |
| POST | `/api/lots/:id/reject-request` | `lab.manage` |

### sales (lifecycle)
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/api/sales` | `pos.sell` / `reports.view` | |
| POST | `/api/sales` | `pos.sell` | atomic create + bead flips + Movement + AuditLog |
| GET | `/api/sales/:id` | | |
| POST | `/api/sales/:id/payments` | `pos.sell` | recordPayment |
| PATCH | `/api/sales/:id/payments/:pid/clear` | `pos.sell` | clearChequePayment |
| PATCH | `/api/sales/:id/payments/:pid/bounce` | `pos.sell` | bouncePayment |
| PATCH | `/api/sales/:id/edit` | `pos.edit` | recommender code gate |
| POST | `/api/sales/:id/returns` | `pos.edit` | credit note pattern |
| POST | `/api/sales/:id/notifications` | `pos.sell` | recordInvoiceSend |
| POST | `/api/sales/:id/shipments` | `pos.sell` | website orders |
| POST | `/api/sales/:id/shipments/:idx/notifications` | `pos.sell` | shipment update SMS |

### exhibitions
| Method | Path | Perm |
|---|---|---|
| GET / POST / PATCH / DELETE | `/api/exhibitions/:id?` | `exhibition.manage` |
| POST | `/api/exhibitions/:id/close` | `exhibition.manage` (gates on pending dues) |
| POST | `/api/exhibitions/:id/reopen` | `exhibition.manage` |
| PATCH | `/api/exhibitions/:id/recommender-code` | `exhibition.manage` |
| GET / POST / PATCH / DELETE | `/api/exhibition-expenses?exhibitionId=` | `exhibition.operate` |

### dispatches
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/api/dispatches` | `inventory.view` | |
| POST | `/api/dispatches` | `inventory.transition` | pack-gate; founder_store dest auto-accepts |
| POST | `/api/dispatches/:id/accept` | `exhibition.accept` | recommender code |
| POST | `/api/dispatches/transfer-in` | `inventory.transition` | Mumbai recall / inward |

### discrepancies (reconciliation)
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/api/discrepancies` | auth | scoped to own reports unless `reconciliation.manage` |
| POST | `/api/discrepancies` | auth | any authenticated user can raise |
| PATCH | `/api/discrepancies/:id` | reporter or responsible or `reconciliation.manage` | self-edit while open |
| POST | `/api/discrepancies/:id/approve` | `reconciliation.approve` | requires `writeOffNote` |

### feedback
| Method | Path | Perm |
|---|---|---|
| GET | `/api/feedback` | `feedback.manage` |
| POST | `/api/feedback/:saleId/submit` | (public, token-gated) |
| POST | `/api/feedback/:id/respond` | `feedback.manage` |
| POST | `/api/feedback/:id/resolve` | `feedback.manage` |
| POST | `/api/feedback/:id/request` | `feedback.manage` (45-day trigger) |

### imports (legacy CSV)
| Method | Path | Perm |
|---|---|---|
| GET | `/api/import-batches` | `users.manage` |
| POST | `/api/import/customers` | `users.manage` |
| POST | `/api/import/beads` | `users.manage` |
| POST | `/api/import-batches/:id/undo` | `users.manage` |

---

## 8. Domain model — the bead lifecycle

```
PROCUREMENT          VISUAL INSPECTION        RRTL LAB                       PRODUCT / SALE
NT bulk lots    →    bay: accept/reject  →    claim batch → test 1 bead  →   priced product →
Store T / Store S    (1 session at a time)    at a time → certify/return     stores / POS → feedback
```

### Two-tier inventory

- **Lot** — bulk pre-certification stock. Quantity-counted, not individually
  identified. Splits create **child lots** with a derived code suffix
  (`LOT-2025-0094-A`, `-B`...) and `sourceLotId` pointing to the purchased
  root. Procurement reports roll children back up to the root for spend
  reconciliation.
- **Bead** — uniquely-certified single asset post-lab. Has a barcode, an
  RRTL certificate (PDF generated client-side via `lib/cert.ts`), price
  resolved live from the SKU master, and a full Movement timeline.

### Bead state machine

`sellable` (default) → `reserved` (in transit) → `sellable@destination` |
`sellable` → `sold` (immutable until refund flips back to sellable) |
`sellable` → `recombined` (consumed into a combination) → `sellable` (on break) |
`sellable` → `missing` / `broken` (via discrepancy) → `archived` (after write-off approval)

### Combinations (Bandhs)

- `Combination` is an assembled product (Saraswati Bandh, Wealth Pendant, etc.)
  built from N component beads.
- Standalone products use the SKU master (catalog category=`bandh`); custom
  combos are ad-hoc with a `title` + `componentBeadIds`.
- Every combination gets its own printable barcode (`<prefix><yyyymm><seq>`,
  e.g. `SAR20260200006`). Price resolved live via `combinationPrice(db, c)`.
- Break: returns component beads to `sellable` at the combination's current
  location (so exhibition breaks stay on-site; Mumbai breaks return to Mumbai).
  `brokenInfo` snapshots the disposition.

### Sales (Tally-style)

- `Sale.kind` ∈ `'invoice' | 'credit_note'` — credit notes link via
  `relatedSaleId` and use `CN-<channel-tail>-NNNN` numbering.
- `Sale.channel` ∈ `'walk_in' | 'website' | 'exhibition'` — drives bill prefix
  (`BILL-MUM`, `BILL-WEB`, `BILL-PUNE`, etc.) and per-channel report pivots.
- `Sale.customerSnapshot` — frozen at billing time. Historical invoices stay
  immutable even when the customer master is edited later.
- `Sale.editLog[]` — every bill edit captures `before/after/reason/approver`.
- `Sale.shipmentEvents[]` — for website orders only. Tracks
  packed → shipped → delivered with provider/AWB/ETA + per-event notifications.

### Movements + AuditLog

Every state change writes BOTH:
- `Movement` — the physical/logical event (transfer, dispatch, accept, sale,
  state_change, repack, sale.return, etc.). Powers Bead Passport timeline.
- `AuditLog` — the user-attributed event for compliance (`sale.create`,
  `discrepancy.approve`, `dispatch.accept`, etc.). Filterable in `/audit`.

---

## 9. Demo data + seed scripts

### Individual seeds (idempotent — skip on existing IDs)

| Script | Creates |
|---|---|
| `seed:founder` | The founder user (env-driven name + email + password) |
| `seed:staff` | All 18 non-founder users + their secret codes |
| `seed:customers` | 13 customers across 5 cities |
| `seed:masters` | 5 vendors + 7 locations (Mumbai, Store S, Store T, Delhi, RRTL Lab, Insp Bay, Pune ground) |
| `seed:procurement` | 15 batches + 59 lots over 6 months |
| `seed:beads` | 8 demo beads + certificates |
| `seed:catalog` | 5 size grades + 14 SKUs (singles + bandhs + combinations) |
| `seed:sales` | 3 demo sales |
| `seed:exhibitions` | 2 exhibitions (Pune active, Delhi planned) + 9 expenses |

### `seed:demo` — the full presenter dataset

Wipes every transactional collection and rebuilds:
- 19 users + 5 vendors + 13 customers + 15 batches + 59 lots + 21 lab batches
- 373 certified beads + certs (most resolved through the state machine, some
  intentionally at every state for demo coverage)
- 23 sales (10 walk-in / 8 expo / 5 website with shipment progression) totalling ₹3.1L
- 3 exhibitions, 4 dispatches, 2 discrepancies (1 open), 12 feedback rows
- 449 movement rows + 75 audit rows
- **5 "live demo hooks"** ready to action on stage (see DEMO_PLAYBOOK.md)

Run with `STAFF_PASSWORD=rudralife123 npm run seed:demo`. The founder password
persists across reruns.

### Backfill scripts

| Script | Purpose |
|---|---|
| `backfill:inspection` | Tags historic split lots with their `inspectionRequestId` |
| `backfill:bead-sku` | Resolves `skuId` for every bead missing it (matches by mukhi + sizeTier) |

---

## 10. Recipe — adding a new feature

The standard pattern, end-to-end:

### 1. If a new collection is needed

Add a Mongoose model:
```ts
// apps/api/src/models/Thing.ts
import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const ThingSchema = new Schema({
  _id: { type: String, default: () => `thing_${nanoid(10)}` },
  name: { type: String, required: true, trim: true },
  // ...
}, { timestamps: true, toJSON: { virtuals: true, transform: (_d, ret) => { delete ret.__v; return ret } } })

ThingSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type ThingDoc = HydratedDocument<InferSchemaType<typeof ThingSchema>>
export const Thing = model<InferSchemaType<typeof ThingSchema>>('Thing', ThingSchema)
```

Mirror the type in `packages/shared/src/types.ts`.

### 2. Add the route file

```ts
// apps/api/src/routes/things.ts
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Thing } from '../models/Thing.js'
import { requirePerm } from '../middleware/auth.js'
import { AuditLog } from '../models/AuditLog.js'

const CreateBody = z.object({ name: z.string().min(1) })

export async function thingsRoutes(app: FastifyInstance) {
  app.get('/things', { preHandler: [requirePerm('inventory.view')] }, async () => {
    const things = await Thing.find().sort({ createdAt: -1 })
    return { things: things.map((t) => t.toJSON()) }
  })

  app.post('/things', { preHandler: [requirePerm('inventory.transition')] }, async (req, reply) => {
    const parsed = CreateBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })
    const thing = await Thing.create({ ...parsed.data })
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'thing.create',
      entityKind: 'thing', entityId: thing._id, meta: { name: thing.name },
    })
    return reply.code(201).send({ thing: thing.toJSON() })
  })
}
```

Register in `apps/api/src/index.ts`:
```ts
import { thingsRoutes } from './routes/things.js'
// ...
app.register(thingsRoutes, { prefix: '/api' })
```

### 3. Add the web sync helper

```ts
// apps/web/src/data/thingsSync.ts
import { api } from '@/lib/apiClient'
import { update } from './store'
import type { Thing } from '@/lib/types'

export async function refreshThings() {
  try {
    const { things } = await api.get<{ things: Thing[] }>('/api/things')
    update((db) => { db.things = things.map(strip) })
  } catch { /* swallow — boot continues with stale data */ }
}

export function upsertLocalThing(t: Thing) {
  update((db) => {
    const idx = db.things.findIndex((x) => x.id === t.id)
    if (idx >= 0) db.things[idx] = t
    else db.things.unshift(t)
  })
}

const strip = (t: any): Thing => { const { _id, ...rest } = t; return { ...rest, id: t.id ?? t._id } as Thing }
```

Add to AuthContext's `Promise.all(refresh*)` calls.

### 4. Add the repo wrapper

```ts
// apps/web/src/data/repo.ts
async createThing(input: { name: string }, _actor: ID): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await api.post<{ thing: Thing }>('/api/things', input)
    upsertLocalThing(res.thing)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Failed to create thing.' }
  }
},
```

### 5. Wire the UI

```tsx
// apps/web/src/pages/Things.tsx
const { user } = useAuth()
const db = useDb()
const things = db.things
async function onCreate() {
  const r = await repo.createThing({ name: 'New thing' }, user!.id)
  if (!r.ok) alert(r.error)
}
```

Add the route in `App.tsx` + the nav item in `components/nav.tsx`.

---

## 11. Production deployment

`docker-compose.yml` at the repo root spins up:
- **nginx** (port 80 → web static + `/api/*` proxy → api:4000)
- **api** (Fastify, builds from `apps/api`)
- **web** (Vite production build served via nginx)
- **mongo** (`mongo:7`)
- **redis** (reserved for future session/queue use; not currently used)

```bash
docker compose up --build -d
```

`infra/nginx.conf` does the routing. Configure SSL termination at your edge
(Cloudflare or a Let's Encrypt cert in nginx) — the bundled config is plain
HTTP.

**Env vars in production**: set every var in `.env.example` with real values.
At minimum: `MONGODB_URI`, `JWT_SECRET` (regenerate per environment),
`WEB_ORIGIN` (your production hostname), `FOUNDER_*`, and the chosen
notification provider's keys.

---

## 12. Known gotchas

1. **Type-check both apps separately.** The root `npx tsc --noEmit` is a
   false green — it checks nothing (root tsconfig has `files:[]` + project
   references only). Use `npm run typecheck` or
   `npx tsc -p tsconfig.app.json --noEmit` in each app.

2. **`mongod` must be running.** API boot will hang if Mongo isn't listening
   on `MONGODB_URI`. `brew services list` to check on macOS.

3. **Vite caches aggressively.** When schema changes in `packages/shared`
   don't reflect, restart the Vite dev server (HMR doesn't always invalidate
   workspace-package types).

4. **Auth cookies are httpOnly.** You cannot read them from JS — use
   `/api/auth/me` to verify session state. The apiClient's transparent
   refresh handles expiry automatically.

5. **`Date.now()`, `Math.random()`, and argless `new Date()` are banned in
   Workflow scripts.** Not relevant to feature code; only matters if you're
   building Workflow harnesses for cron-style tasks.

6. **Preview server quirks.** The `npm run dev:api` script uses `tsx watch`
   for hot-reload. If you launch it under `nohup` or another process manager
   without `watch`, you'll need to restart the API manually after every code
   change.

7. **Sidebar hidden under `lg:` breakpoint.** The AppShell uses
   `hidden lg:flex` on the sidebar (≥1024px). If you test in narrow
   viewports, the navigation collapses.

8. **Some legacy localStorage state may linger.** The web's `data/store.ts`
   still maintains a `rudralife.db.v51` cache for the few non-migrated
   modules. If you change DB shape (the `KEY` constant), bump the version
   number so users auto-load fresh seed.

9. **Founder vault dispatches auto-accept.** `createDispatch` to a
   `founder_store` location skips the recommender-code step and immediately
   marks the dispatch `accepted`. The web's `createDispatch` mirror handles
   the `status === 'accepted'` short-circuit.

10. **Recommender code ≠ password.** Codes are 4-digit PINs stored as plain
    strings on the User / Exhibition / Location. They gate operational
    approvals only; user auth still requires the full bcrypt-hashed password.

---

## 13. Pending backlog

These items are blocked on client-supplied inputs or are explicit
"future-phase" work:

### Client-blocked

1. **Named product types** (Trijuti, Gauri Shankar, Ganesh, Sawar) flowing
   through procurement → inspection → certificate. Needs:
   - Cert card physical size (for print calibration)
   - Type list + each type's barcode code prefix
2. **Tally invoice GST mode** (CGST/SGST/IGST + HSN codes + GSTIN). Needs:
   - Seller GSTIN
   - HSN code for Rudraksha (likely 7117 or 1404)
3. **Real notification provider wiring.** AiSensy / DoubleTick / SMTP keys
   live in `.env`. Today the mock provider logs intent. Swap the single
   `getProvider()` line in `apps/api/src/lib/notifications.ts` to go live.

### Engineering follow-ups (low priority)

- Hard-delete cleanup of legacy `assigned_to_exhibition` references on old
  certificates (cosmetic — the runtime state machine no longer uses that
  value as of v45).
- Web-side optimistic updates for high-frequency mutators (POS payment
  recording, etc.) — currently every mutator round-trips before re-rendering.
- Background job runner for the 45-day feedback request (currently fires on
  manual click only).

### Things that look incomplete but aren't

- The "Reconciliation → Refunds" tab existed in two forms (per-exhibition +
  central). The central one in `pages/Reconciliation.tsx` is the authoritative
  surface; the per-exhibition view is intentionally a subset.
- `repo.ts` still has a few `update(db => …)` blocks. Those are **mirror**
  blocks that run AFTER an API write returns, syncing the in-memory cache.
  Not local-first holdovers; they're intentional cache writes.

---

## Quick links

- **Repo root**: `/Users/sachin/Projects/rudralife/` (development machine)
- **Demo presenter walkthrough**: [DEMO_PLAYBOOK.md](./DEMO_PLAYBOOK.md)
- **Older living reference (dated 2026-05-26)**: [PROJECT_REFERENCE.md](./PROJECT_REFERENCE.md)
- **Env template**: [.env.example](./.env.example)

If you get stuck:
1. Check the API logs (`tail -f /tmp/rudralife-api.log` if launched via
   nohup, or watch the terminal where `npm run dev:api` is running).
2. Open the browser console — apiClient logs every 401-refresh-retry and any
   API errors.
3. Hard-refresh (Cmd+Shift+R) — Vite + browser cache combine to mask many
   "works on my machine" issues.
4. Reset the DB to a clean demo state: `STAFF_PASSWORD=rudralife123 npm run seed:demo`.

Welcome aboard.
