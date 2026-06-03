# Rudralife IMS — Presenter's Demo Playbook

Last refreshed: 2026-06-02 · Demo data spans the last 6 months.

This playbook walks you through a complete founder presentation. Every scene has:
- **Who** — which user to sign in as
- **Where** — the page to visit
- **What to say** — the value prop / talking point
- **What to do (optional)** — a live action you can take on stage

---

## 0 · Before the presentation

Reset the demo data to a clean state any time with:

```bash
cd ~/Projects/rudralife/apps/api
STAFF_PASSWORD=rudralife123 npm run seed:demo
```

That wipes every transactional collection and rebuilds 6 months of activity in ~10 seconds. Founder password (`founder@rudralife.com` / `Rudraksha@2026!Secure`) is preserved across reruns.

Then start the app:
```bash
cd ~/Projects/rudralife
npm --workspace @rudralife/api run dev   # API on :4000
# in another terminal:
npm run dev                              # Web on :5190
```

Open **http://localhost:5190**.

---

## Demo credentials cheat-sheet

| Role | Email | Password | Why you'd sign in |
|---|---|---|---|
| **Founder / Super Admin** | founder@rudralife.com | Rudraksha@2026!Secure | The hero role — reports, approvals, vendor master |
| Admin | admin@rudralife.com | rudralife123 | Show vendor name gating |
| Warehouse | warehouse@rudralife.com | rudralife123 | Procurement intake + dispatch |
| Inspector (Deepak) | inspector1@rudralife.com | rudralife123 | Live demo hook #1 (inspection session) |
| Lab (Dr. Kavita) | lab1@rudralife.com | rudralife123 | RRTL certification |
| Recommender Yash | yash@rudralife.com | rudralife123 | Pune expo — PIN `4321` for live demo hook #2 |
| Recommender Hemlata | hemlata@rudralife.com | rudralife123 | Delhi store — PIN `7777` |
| Accountant Sanjay | accountant@rudralife.com | rudralife123 | POS billing, cheque clearance |
| Mala Maker Lata | malamaker@rudralife.com | rudralife123 | Product creation (bandhs) |

The founder's `secretCode` (used for bill edits / returns) is `0000`.

---

## The 5 live demo hooks

These are the bullets you can pull off on stage to make the demo feel alive. Each is pre-loaded in the data and ready to action:

1. **Open inspection request at the bay** — *INSP-2025-0001* + *INSP-2025-0002*, 15 + 10 pcs awaiting Deepak's session
2. **Pending dispatch to Pune Expo** — *DSP-2026-P02*, 5 beads awaiting Yash's acceptance (his PIN is `4321`)
3. **Pending cheque on Arjun's BILL-MUM-0001** — ₹1,85,000 cheque cleared on stage (sale_xxxx with `dueTotal: ₹185000`)
4. **Open discrepancy at Pune** — `disc_pune_demo` broken bead awaiting founder approval
5. **Pending 45-day feedback** — 5 rows in `pending` status ready for Yash to send via WhatsApp

I'll signpost each one inline below.

---

## Scene 1 — The hero shot (Founder, /)

**Who:** Sign in as founder.
**Where:** `/` (Dashboard)

**What to say:**
> "Every bead, every state, fully traceable. This is the founder dashboard — the highest-altitude view of the business. Notice how the layout is permission-aware: the founder sees Revenue, Sellable Stock, Open Risks, and Pending Dues at a glance. If you were Sanjay the accountant, you'd see a different slim 'My contribution' card. Every role gets the dashboard they need."

**What to point at:**
- KPI tiles up top
- Queue cards in the middle (RRTL Lab, Visual Inspection, Bill follow-ups, etc.)
- Insights row at the bottom — top customers by lifetime spend, revenue by channel, Mukhi mix

---

## Scene 2 — The Reports Hub (Founder, /reports)

**Where:** `/reports`

**What to say:**
> "Every report in one place. This isn't 11 tabs jammed in a row — it's a hub. Sales & Revenue, Inventory & Stock, Customer Intelligence, Operations & Risk, AI Intelligence. Each tile drills into a focused report. And as Rudralife grows, new reports just become new tiles — the navigation doesn't have to change."

**What to do:** Type "ageing" or "ltv" in the search box. Watch reports filter in real-time.

Then click into:
- **Customer overview** → LTV leaderboard (Arjun + Lakshmi top the chart with ₹3L+ between them)
- **Bead Passport** → scan a barcode you'll see live (next scene)
- **Visual inspection** → vendor-rejection-rate table; if any vendor is ≥10% it tints amber

---

## Scene 3 — Bead lifecycle in 30 seconds (Founder)

**Where:** `/reports/passport` → type any seeded barcode

**What to say:**
> "This is the heart of the system. Every bead has a passport. Type any barcode and you see its full life: procured from vendor X on date Y, sent to inspection, accepted to RRTL, certified by Dr. Kavita on date Z, packed, dispatched to the Pune expo, sold to customer. Every event timestamped, every actor named."

**What to do:** Drop in a known sellable bead — try `RUD5MR202506...` (the most recent batch's beads have that prefix shape).

Then toggle to **Aged Stock** view and show the 4 beads sitting in the 180+ days bucket — those are revenue leakage candidates for the founder to follow up on.

---

## Scene 4 — Procurement (Founder, /procurement)

**Where:** `/procurement`

**What to say:**
> "15 procurement batches over 6 months, ₹40L+ in raw stock. Filter strip pinned at the top: date range, vendor, store, stock state, search. Default is last 90 days because that's the operational window — older batches surface via 'Show all'. Notice the month group headers — even if we had 5 years of history, the page stays scannable."

**Live action option:** Toggle Stock state to **"Has NT remaining"** — only the recent un-inspected batches show.

**Then jump into the Vendors tab** → 5 vendors with rating, batch count, total spend.

**The role gate moment:** Sign out, sign in as **Priya Nair (admin)**, come back here. The Vendors tab is **gone**. Every chip on the batch cards shows just the code (VND-001) — no vendor names anywhere. That's the "vendor name = founder only" rule the founder asked for.

---

## Scene 5 — Inspection workflow (Inspector Deepak, /inspection)

**Sign in as:** Deepak Joshi (`inspector1@rudralife.com` / `rudralife123`)
**Where:** `/inspection`

**What to say:**
> "When the warehouse sends raw beads for visual inspection, this is what the inspector sees. Two requests waiting — INSP-2025-0001 and INSP-2025-0002. Click any to see lot details, history, full lineage."

**LIVE DEMO HOOK #1:** Click an **Inspect** button on any lot. Enter `accepted: N`, `rejected: M`. Submit. Show how the accepted portion immediately spawns a Lab Batch, and the rejected portion becomes a vendor return. Then click **Details** to see the lineage tree + per-session timeline.

---

## Scene 6 — RRTL Lab (Lab member Dr. Kavita, /lab)

**Sign in as:** Dr. Kavita Iyer (`lab1@rudralife.com`)
**Where:** `/lab`

**What to say:**
> "This is the lab member's surface. Pending lab batches up top. They claim a batch (locks it to them), certify each bead one at a time. Each cert generates a unique barcode — `RUD<mukhi>M<grade><yyyymm><seq>`. The card you print for the customer comes out of this flow."

**Show:** A claimed batch + a recently certified bead with **Print RRTL card** button.

**Then:** The **Repack station** card on the same page — the founder asked for this; lab members can rescan, log a reason, re-stamp the pack date.

---

## Scene 7 — Mumbai Main Store + Bead Passport drill (Founder)

**Sign in as:** Founder
**Where:** `/inventory`

**What to say:**
> "Mumbai Main Store — only sell-ready stock. Filter by Mukhi, scan a barcode, or search. ~300 sellable beads across grades."

**Toggle to** the **Aged stock** filter (180+ days) → there are real beads worth selling promotions on.

**Click any bead** → BeadDetail modal → live timeline, current location, certificate info, **Convert grade** action.

---

## Scene 8 — Customer Master + Customer Ledger (Founder, /customers)

**Where:** `/customers`

**What to say:**
> "13 customers seeded. Two VIPs — Arjun Singh (the high-spend founder customer) and Lakshmi Rao (Bangalore patron). VIP is a manual judgement call set by the admin; it surfaces a Crown chip everywhere this customer appears."

**Click Arjun Singh** → opens **Customer Ledger** (`/customers/cust_3`):
- Lifetime spend ₹2.86L
- 2 purchases (one walk-in BILL-MUM-0001 ₹2.85L, one Shivratri exhibition ₹1.6K)
- Primary recommender: Saumil Seetha
- Outstanding due chip showing **₹1,85,000 pending** (that's our cheque clearance hook)
- Full bills timeline + refund history + feedback

**Talking point:** "The founder asked: 'who are my real VIPs? Who's about to churn?' This page answers it."

---

## Scene 9 — Pune Spiritual Expo (the active expo) (Founder, /exhibitions)

**Where:** `/exhibitions` → click **Pune Spiritual Expo 2026**

**What to say:**
> "The active expo. 15 beads on-site, 4 sales already finalized totalling ~₹5K, and an open discrepancy (a bead broken during display setup). Notice the tab strip — Stock, Dispatches, Reconciliation, Products, POS, Expenses, Team."

**Click through the tabs:**
- **Stock** — the 15 beads currently at Pune
- **Dispatches** — DSP-2026-P01 accepted; *DSP-2026-P02 pending — this is live hook #2*
- **Reconciliation** — lifecycle view; the 4 sold beads, the 1 broken bead, the on-site stock
- **Products** — built on-site (we have one Saraswati Bandh in some seeded state)
- **POS** — locked to this expo; tab to see existing bills + ring a new one
- **Expenses** — 5 expenses, ₹37K total spend
- **Team** — Yash + Saumil + Hemlata + **Dr. Tanay Seetha** (founder is on the roster as recommender) + Sanjay (accountant) + Lata (mala maker) + Sunita + Anil (helpers)

---

## Scene 10 — LIVE HOOK #2 (accept dispatch) (Recommender Yash)

**Sign in as:** Yash Seetha (`yash@rudralife.com`)
**Where:** `/exhibitions/exh_pune/dispatches`

**Open the pending DSP-2026-P02 card.** Scan the 5 incoming barcodes (or just toggle them on). Enter Yash's PIN **`4321`**. Click Accept.

**What to say:**
> "Yash just accepted the new stock. The beads move from 'reserved' in Mumbai to 'sellable' at Pune. The dispatch flips to accepted. Audit log captures it under his name."

---

## Scene 11 — LIVE HOOK #4 (approve discrepancy) (Founder, /reconciliation)

**Sign back in as:** Founder
**Where:** `/reconciliation`

**What to say:**
> "Founder oversight surface. Open Pune discrepancy — a bead broken during display setup, reported by Yash with a photo. Click Approve. Now it's written off and reflected in the Pune expo's reconciliation balance."

**Action:** Click **Approve** on `disc_pune_demo`.

---

## Scene 12 — LIVE HOOK #3 (cheque clearance) (Founder, /bills)

**Where:** Search for **Arjun Singh** or navigate to BILL-MUM-0001

**What to say:**
> "Arjun's bill — he paid ₹1L cash up front and gave a cheque for ₹1.85L. The cheque has been sitting pending since the sale 8 days ago. Today the bank confirmed clearance. One click, and the bill flips to 'Paid in full'."

**Action:** Click the **Mark cleared** button on the pending cheque payment row. Watch:
- Paid: ₹1L → ₹2.85L
- Due: ₹1.85L → ₹0
- Status chip: Pending clearance → Paid in full
- Audit log gets a `payment.clear` entry

---

## Scene 13 — LIVE HOOK #5 (send 45-day feedback) (Recommender Yash)

**Sign in as:** Yash Seetha
**Where:** `/feedback`

**What to say:**
> "45 days after every sale, a feedback request goes to the customer. Some are pending, some sent, some submitted, some closed. Yash sees his recommended customers awaiting follow-up. He sends the request via WhatsApp — one click."

**Action:** Find any feedback row in **pending** status. Click **Send request**. Pick WhatsApp. Watch the modal preview the exact template message. Click **Send now**.

**Talking point:** "This goes through our notification provider. Today it's the mock provider (logs the message to the server). When you flip the env vars to AiSensy or DoubleTick + your real credentials, it sends a real WhatsApp message — zero code change."

---

## Scene 14 — LIVE HOOK #1 (inspection session) (Inspector Deepak)

**Sign in as:** Deepak Joshi
**Where:** `/inspection`

**Action:** Open INSP-2025-0002 (10 pcs of 7 Mukhi from VND-003). Click **Inspect**. Enter `accepted: 9`, `rejected: 1`. Submit. A new Lab Batch spawns automatically.

**Show:** Switch to Completed tab. The session is now logged. Click **Details** → see the full lineage including the 9-piece accepted child lot (now at lab) + the 1-piece vendor return + the inspector's name + timestamp.

---

## Scene 15 — Audit Log (Founder, /audit)

**Sign back in as:** Founder
**Where:** `/audit`

**What to say:**
> "Every consequential action recorded immutably. 75+ entries from the demo seed. Filter by action family — Sales & POS, Inventory, Procurement, etc. Filter by actor — show me everything Yash did. Filter by entity — show me everything that touched sale_X. Toggle 'Approval-gated only' to see the high-stakes actions: bill edits, returns, founder approvals. Export to CSV for compliance."

**Live action:** Filter to **Approval-gated only**. Show the 2-3 entries (founder approval on discrepancy, Yash's dispatch acceptance with code, etc.). Click any row to expand and see the full meta JSON.

---

## Scene 16 — Reports deep dive (Founder, /reports/affinity)

**Where:** `/reports/affinity`

**What to say:**
> "Marketing intelligence. Group customers by which Mukhi they've bought. By individual Mukhi or by range (1-5 / 5-10 / 10-14 / 14+). Lakshmi bought 5 Mukhi + 6 Mukhi — she's in two buckets. Click any customer to drill into their ledger. CSV export per bucket → hand to the marketing team."

**Also visit:**
- `/reports/recommenders` → Yash leads with ₹X revenue over Y bills. Show per-recommender feedback stats.
- `/reports/sales` → revenue by Mukhi (chart) + by recommender (chart). Total ₹3L+ over 6 months.
- `/reports/risk` → missing/broken counts + value at risk.

---

## Scene 17 — The vendor-name gate (Admin Priya, /procurement)

**Sign in as:** Priya Nair
**Where:** `/procurement`

**What to say:**
> "Vendor relationships are commercially sensitive. Only super admin sees vendor names. Notice — Vendors tab is gone, batch chips show only codes (VND-001), search by name doesn't work. Priya can do procurement but she can't see who the supplier is."

**Toggle back to founder.** Same page, names visible again, Vendors tab restored.

---

## Scene 18 — Sales returns (Credit Note) (Founder, any bill detail)

**Where:** Any sale bill detail page

**What to say:**
> "Sales return = credit note. Per-line returns from any invoice. The original bill stays immutable; a linked credit note is created. The bead returns to sellable. Refund recorded with a mode. All gated by recommender code + reason."

**Live action option:** Open any walk-in sale, click **Return / Refund**, return 1 unit. Confirm via the recommender code (Saumil = `8765` etc.). Bill detail now shows a 'Linked credit notes' section.

---

## Scene 19 — Settings + provider health (Founder, /settings)

**Where:** `/settings`

**What to say:**
> "Settings is intentionally lean today — password rotation, theme. The notification providers (WhatsApp + Email) live in `apps/api/.env`. Mock is the default — when you're ready to go live, drop AiSensy or DoubleTick credentials + Gmail App Password into env, restart the API, you're sending real messages. Zero code change."

---

## Closing — talking points

> "Three things make this system different from a generic ERP:
>
> 1. **Bead-level lifecycle.** Every bead has a passport. Provenance from vendor to customer is non-negotiable for Rudraksha.
> 2. **Role-aware.** What you see depends on who you are. Vendor names hidden from admin. Founder dashboard ≠ accountant dashboard. Cost numbers locked to super admin.
> 3. **Audit-grade trust.** Every consequential action — bill edit, return, dispatch, discrepancy approval — is signed by the actor + reason + (where it matters) a recommender's secret code. There is no untraceable change anywhere in the system."

---

## Appendix A — Quick "reset between dry runs"

If you accidentally close a hook (e.g. you already cleared Arjun's cheque), re-run the seed:

```bash
cd ~/Projects/rudralife/apps/api
STAFF_PASSWORD=rudralife123 npm run seed:demo
```

10 seconds. Page refresh. You're back to a pristine demo state.

## Appendix B — Bills + entities by name

| Demo entity | What it represents | Where it lives |
|---|---|---|
| BILL-MUM-0001 | Arjun's ₹2.85L 1 Mukhi sale (pending cheque) | `/bills/sale_xxxx` (search Arjun) |
| BILL-SHIV-0001..4 | Mumbai Shivratri expo sales | Shivratri exhibition (closed) |
| BILL-PUNE-0001..4 | Pune expo sales | Pune exhibition (active) |
| BILL-WEB-0001..5 | Website orders w/ shipment states | Filter `/pos` Bills by channel |
| BILL-DEL-0001..3 | Delhi store walk-in sales | Delhi store POS |
| INSP-2025-0001..2 | Open inspection requests at bay | `/inspection` |
| DSP-2026-P01 | Accepted Pune dispatch (15 beads) | Pune Dispatches tab |
| DSP-2026-P02 | **PENDING** Pune dispatch (5 beads) | Pune Dispatches tab — LIVE HOOK |
| DSP-2026-D01 | Accepted Delhi dispatch | Delhi store inward |
| disc_pune_demo | Open broken-bead discrepancy at Pune | `/reconciliation` — LIVE HOOK |
| exh_shiv | Mumbai Mahashivratri 2025 (closed) | `/exhibitions` |
| exh_pune | Pune Spiritual Expo 2026 (active) | `/exhibitions` — main demo |
| exh_blr | Bangalore Yoga Sangam 2026 (planned) | `/exhibitions` |

## Appendix C — Demo data scale

| Collection | Count |
|---|---|
| Users | 19 (founder + 18 staff) |
| Vendors | 5 |
| Customers | 13 (2 VIP) |
| Procurement batches | 15 over 6 months |
| Lots | 59 |
| Beads (certified) | 373 |
| Sales | 23 (10 walk-in / 8 expo / 5 website) |
| Total revenue | ~₹3.1L |
| Exhibitions | 3 (closed / active / planned) |
| Expenses | 11 across 2 expos (~₹70K) |
| Dispatches | 4 |
| Discrepancies | 2 (1 resolved, 1 OPEN) |
| Feedback rows | 12 (across pending → closed states) |
| Audit log entries | 75+ |
| Movements | 449 |
