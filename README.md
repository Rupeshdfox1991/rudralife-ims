# Rudralife IMS — Rudraksha Lifecycle Management Platform

An enterprise operations platform purpose-built for the Rudraksha business:
tracks the **complete lifecycle of every bead** — sourcing → visual inspection
→ RRTL certification → productization → warehousing → exhibition dispatch →
on-site sales → customer feedback → returns / recombination — as a single,
fully auditable "living inventory."

> SAP-grade operational integrity · Apple-grade experience.

---

## 📘 Where to start

| If you are a... | Read |
|---|---|
| Developer picking up the project | **[HANDOFF.md](./HANDOFF.md)** — the comprehensive onboarding doc |
| Presenter running the demo | [DEMO_PLAYBOOK.md](./DEMO_PLAYBOOK.md) — scene-by-scene walk-through |
| DevOps deploying it | [HANDOFF.md §11](./HANDOFF.md#11-production-deployment) + [docker-compose.yml](./docker-compose.yml) |

---

## Quick start (local dev)

```bash
# 0. Prereqs
brew install node@20 mongodb-community
brew services start mongodb-community

# 1. Install + env
cd ~/Projects/rudralife
npm install
cp .env.example .env                              # then set JWT_SECRET + FOUNDER_PASSWORD

# 2. Seed
cd apps/api
npm run seed:founder
STAFF_PASSWORD=rudralife123 npm run seed:demo     # full 6-month demo data

# 3. Run
cd ../..
npm run dev:api                                   # terminal 1 → API on :4000
npm run dev                                       # terminal 2 → Web on :5190
```

Sign in at **http://localhost:5190** as `founder@rudralife.com` /
`Rudraksha@2026!Secure` (or whatever you set in `.env`).

Full credential cheat-sheet in [HANDOFF.md §3](./HANDOFF.md#3-local-development-setup).

---

## Stack

- **Web**: React 19 · Vite · TypeScript · Tailwind 3 · React Router 7 · Recharts 2
- **API**: Fastify · Mongoose · @fastify/jwt · Zod · bcrypt
- **Database**: MongoDB 7
- **Shared**: TypeScript types + RBAC matrix in `packages/shared/`
- **Notification providers** (pluggable): AiSensy / DoubleTick (WhatsApp), SMTP (email),
  with a mock fallback for dev

---

## What it does

- **Unique bead identity** — every certified bead is a uniquely barcoded
  asset (`RUD<mukhi>M<gradeCode><YYYY><MM><seq>`) with an RRTL certificate
  and full movement history.
- **Two-tier inventory** — bulk *lots* (pre-certification) with lineage-aware
  splits; unique *beads* (post-certification) with a guarded state machine.
- **Procurement → Inspection → RRTL Lab** — vendor batches, quantity
  reconciliation (accept / reject / vendor-return), X-ray parameters,
  certificate + barcode minting. **Founder-priority RRTL queue** ranks
  founder-raised requests above all others with a crown badge.
- **Catalog & pricing** — dynamic SKUs, size tiers (Small / Regular / Large /
  XL / Super XL), productization of certified beads, grade conversion with
  immutable conversion ledger.
- **Combinations** — assemble Bandhs / pendants from beads (parent-child);
  breaking restores loose inventory with who/why/returned/sold/pending
  tracking.
- **Exhibition engine** — create exhibitions, assign roles, barcode dispatch,
  and a hard rule: *stock is invisible until the recommender physically
  accepts it with their secret code*. Inter-store and inter-exhibition
  transfers supported.
- **Point of Sale** — scan-to-bill, channel-aware bill numbering
  (`BILL-MUM` / `BILL-WEB` / `BILL-PUNE`), partial / credit / cheque
  payments with cheque clearance tracking. **Bill edits require recommender
  approval code** and write an immutable before/after audit entry. Returns
  via Tally-style Credit Notes.
- **Reconciliation** — missing / broken / damaged with mandatory reason,
  photo evidence, and **founder approval with a mandatory write-off note**.
  Original reporter + responsible person can edit while open; reasons lock
  on approval.
- **CRM & feedback** — customer ledger (LTV, repeat, VIP, Mukhi affinity)
  and the 45-day post-sale feedback loop (positive → testimonial, negative
  → recommender follow-up).
- **Reports + heuristic AI insights** — 12+ pivots (inventory aging, sales
  by channel/recommender, customer LTV, mukhi affinity, broken products,
  away from Mumbai, etc.) plus actionable insights surfaced at the top of
  the Reports hub.
- **RBAC + audit** — 9 roles with a granular permission matrix; per-user
  overrides via `extraPermissions[]` / `revokedPermissions[]`. Every
  consequential action writes to an immutable AuditLog.

---

## Repo layout

```
rudralife/
├── apps/
│   ├── api/              Fastify + Mongoose backend
│   │   └── src/
│   │       ├── models/   24 Mongoose models
│   │       ├── routes/   19 route files
│   │       ├── scripts/  Seed + backfill scripts
│   │       └── middleware/, utils/, lib/
│   └── web/              Vite/React frontend
│       └── src/
│           ├── pages/    One file per top-level route
│           ├── components/  AppShell, nav, modals, charts
│           ├── data/     repo (mutators) + sync helpers + in-memory store
│           ├── lib/      apiClient, selectors, RBAC re-exports, formatters
│           └── contexts/ AuthContext
├── packages/shared/      Canonical types + RBAC matrix
├── docker-compose.yml    Production stack: nginx + api + web + mongo + redis
├── infra/nginx.conf      Reverse proxy config
├── HANDOFF.md            ← New developer? Read this.
├── DEMO_PLAYBOOK.md      Presenter walk-through
└── .env.example          Copy & edit
```

Full breakdown in [HANDOFF.md §4](./HANDOFF.md#4-repo-layout).

---

## Useful commands

```bash
npm run dev                    # Web dev (Vite, port 5190)
npm run dev:api                # API dev (tsx watch, port 4000)
npm run build:web              # Production build → apps/web/dist
npm run build:api              # Production build → apps/api/dist
npm run typecheck              # Strict type-check both apps

# From apps/api
npm run seed:founder           # First-time founder user
STAFF_PASSWORD=rudralife123 \
  npm run seed:demo            # Full 6-month demo dataset (idempotent)
npm run backfill:bead-sku      # Tag any beads missing skuId
```

---

## Production

`docker compose up --build -d` brings up the full stack (nginx, api, web,
mongo, redis). See [HANDOFF.md §11](./HANDOFF.md#11-production-deployment) for
env vars, SSL, and operations notes.

---

## License & contact

Built by DFOX MEDIA for Rudralife. All rights reserved.
