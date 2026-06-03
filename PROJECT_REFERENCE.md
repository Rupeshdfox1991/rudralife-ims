# Rudralife IMS — Project Reference

> Inventory & Rudraksha Lifecycle Management Platform — a single, fully auditable "living
> inventory" tracking every bead from sourcing → inspection → certification → product → sale →
> feedback.
> _Last updated: 2026-05-26_

---

## 1. Run it

```bash
cd ~/Projects/rudralife
npm install      # first time only
npm run dev      # http://localhost:5190
npm run build    # type-check + production build
```

- Data is **local-first** (browser localStorage, key `rudralife.db.v16`). No backend to demo.
- **Don't see recent changes?** Hard-refresh (**⌘ + Shift + R**). When seed data changes the
  version key is bumped so a refresh auto-loads the new dataset; or **Settings → Reset to demo data**.
- The signed-in user persists across reloads — switch via the **user menu (SWITCH USER)**, not the
  sign-in screen.

## 2. Demo logins

| Person | Role | Notes |
| --- | --- | --- |
| **Aarav Mehta** | Founder (super admin) | everything, sees cost prices, sets individual prices |
| Priya Nair | Administrator | ops + users (no cost prices) |
| Vikram Rao | Warehouse Manager | Store S custodian |
| Sunita Patil | Store Team | procurement, inspection |
| **Deepak Joshi / Anjali Desai** | **Inspection Team** | visual inspection, tagged per person |
| **Dr. Kavita Iyer / Rahul Menon / Sneha Rao** | **RRTL Lab** | claim batches, test & certify |
| Rohan Kulkarni / Meera Joshi | Recommender | POS, approve bill edits (PIN 4321 / 8765) |
| Sanjay Gupta | Accountant | POS, reports |
| Lata Shinde | Mala Maker | combinations |
| Anil Verma | Support | CRM, feedback |

## 3. The bead lifecycle (the spine)

```
PROCUREMENT          VISUAL INSPECTION        RRTL LAB                       PRODUCT / SALE
NT bulk lots    →    bay: accept/reject  →    claim batch → test 1 bead  →   priced product →
Store T / Store S    (1 session at a time)    at a time → certify/return     stores / POS → feedback
```

- **Lot** = bulk NT stock (a quantity of one Mukhi from one vendor). Splits keep lineage:
  a split portion gets a **derived code** `LOT-2026-0008-A, -B…` and `sourceLotId` → the purchased
  root, so the procurement breakdown rolls everything back up.
- **Bead** = a unique certified product with a barcode + RRTL certificate + full movement history.
- **Barcode** = `RUD<mukhi>M<gradeCode><YYYY><MM><seq>` → e.g. `RUD5MXLC20260200001`
  (RUD · 5 Mukhi · XL[code XLC] · 2026 · Feb · serial). It is the **permanent identity** and is the
  same code on the certificate and the price sticker. **Price is never in the barcode** — it's looked
  up live, so re-pricing never needs re-barcoding.

## 4. Modules

| Module | Highlights |
| --- | --- |
| **Procurement** | Vendor master (name optional, auto `VND-001`). Batches with **per-line store** (Store T / Store S / **Split T&S** / assign later). Each purchase line shows a **quantity-flow breakdown**: bought · Inspected (visual) · Rejected (visual) · At RRTL · Certified · Rejected by RRTL. |
| **Mumbai Main Store** (left-panel section) | Certified stock ready for sale, split into two sub-tabs: **Individual beads** (loose certified beads, filterable) and **Ready products** (sellable Bandhs/combinations with barcode, location, creator + date, price). |
| **RAW - Non-Tested (NT)** (left-panel section) | Raw bulk NT stock by Mukhi across **Store T / Store S / Unassigned / In inspection / At RRTL**; click a card to drill into its lots (batch + vendor) with inline **→ Store T/S** assign. Unassigned stock must be assigned a store before it can go to RRTL. |
| **Grade conversion** | Re-grade a bead (e.g. 5M Regular → 5M Large) at **both RRTL and the store** (`combination.manage`). Surfaced in **three places**: a **Convert button on every certified-bead row in Inventory**, a **scan-to-convert card on the RRTL Lab page**, and the bead detail → **Actions → Convert**. **Keeps the same barcode** (permanent identity; the grade letter in it becomes historical), re-assigns the matching SKU and takes its **master price** (auto, overridable), logs a conversion + audit trail, and offers a **sticker reprint**. |
| **Visual Inspection** | Store raises **Send-for-inspection** (multi-lot, partial; also re-inspect partially-certified remainders) → **Visual Inspection Bay**. Inspector processes **one session at a time**: accepted → RRTL, **rejected = vendor return** (auto), remainder pending, Done when complete. Every session tagged to the inspector. |
| **RRTL Lab** | Work arrives as **claimable Lab Batches** (`RRTL-2026-Bxx`); a member **claims → locks** it. **Details** view shows lots / generated products / returns / tester. **Test one bead at a time** → fill card fields → **Accept & generate** (mints priced product + certificate + barcode) or **Reject** (product return); success screen, window closes, re-open for the next bead. **No price entry here.** Two image uploads (actual + X-ray). Each action **auto-stamps a testing date** (on the certificate for accepted beads, on the returned lot for rejected ones) — admin record, shown in bead/certificate detail and the batch Details view (not printed on the card). |
| **Catalog & Pricing** | **Products (Price Master)** — SKU per Mukhi × grade, editable (price reflects live everywhere). **Size grades** master (name + barcode code, e.g. Large→`L`, XL→`XLC`). **Individual pricing** — beads of `individuallyPriced` products (14M, 1M) are generated *price-pending*; super admin sets each bead's price (by diameter/spec). **Productize** legacy certified beads. |
| **Products & Combinations** | **Standalone products (Bandhs)** built from individual certified beads at **RRTL or the store** (`combination.manage` granted to lab + store). Pick the catalog product → **scan/select** the component beads → a **new scannable barcode** is generated (`<first-3-letters-of-name><YYYY><MM><seq>`, e.g. `SAR20260500001` — a price-print label, not a `RUD` bead identity) and a **fixed price label** (no separate certificate — price looked up live on scan). **View** shows every component bead's own certified parameters. **Breakable**: components repack with their own certificates and return to the Mumbai store as individually sellable. Catalog holds each product's name + price + barcode prefix (SKU category `bandh`). **Custom combinations** (ad-hoc malas, not in the catalog) follow the **same logic** — they also get a printable 3-letter-prefix barcode, price label, View and break. Every product records **who created it (`createdByUserId`) and the date** — shown on the card ("by … · date") and in View, for records. |
| **Reports** | Inventory / Sales / Risk / Customers / Operational analytics + AI insights, plus an **RRTL Testing** tab: a **date-range filter** (presets + custom from/to) over every bead **tested (accepted)** or **rejected** by the lab in the window, with a per-lab-member breakdown and **CSV export** — for admin scrutiny. |
| **Audit** | Immutable record of every consequential action, with text search **+ a date-range filter** and an **RRTL testing-only scope** (`lot.certify` / `lot.reject_rrtl`) that surfaces a tested/rejected bead tally (from the audit `meta`) and **CSV export** — the same date-range testing pull as Reports, tied to the immutable audit entries. Seed includes historical certify entries so the pull has sample data. |
| **Reconciliation / Customers / Feedback / Users / Settings** | As before (exhibition reconciliation, CRM/LTV, 45-day feedback, RBAC matrix, data reset). |

## 5. Pricing model (important)

- **One barcode = identity.** Price is a separate, live value (`livePrice(db, bead)`).
- **Fixed products** (most Mukhi grades): one master price per Mukhi × grade; editing it updates
  everywhere (POS scan, sticker, valuation) with no re-print.
- **Individually-priced products** (`SKU.individuallyPriced`, e.g. 14 Mukhi, 1 Mukhi): each bead is
  unique → generated **price-pending**; the **super admin** sets/updates each bead's price (typically
  by diameter) in **Catalog → Individual pricing** or the bead detail. RRTL never prices.

## 6. RRTL certificate (matches the client's RRTL card)

- Fields printed: **Product · Authentication (Elaeocarpus Ganitrus Roxb) · Origin · Shape · Weight ·
  Specification · Compartments**, plus **barcode + serial** and the **two images** (actual + X-ray).
- The client uses **pre-printed cards** → the system prints the **data overlay** (`generateCertificateCard`
  → "Print RRTL card"). Exact card size is **calibratable** (pending the client's physical dimensions).
- The test form captures exactly these card fields.

## 7. Architecture & data

```
src/
  lib/      types · stateMachine · rbac · barcode · selectors (livePrice, isIndividuallyPriced) · cert · format
  data/     store (local-first + migrate + version KEY) · seed · repo (all mutations + movements + audit)
  pages/    one per module · components/ (BeadDetail, AppShell, nav, Charts, ui)
```
Key entities: Vendor, PurchaseBatch, **Lot** (sourceLotId, testRequestId, inspectionRequestId,
labBatchId, preLabState, rejectStage, rejectedByUserId, inspectedByUserId), **Bead**, **Certificate**
(params incl. authentication/shape/compartment/specifications/productName, real+xray image urls),
**SKU** (individuallyPriced), **SizeGrade**, **TestingRequest**, **InspectionRequest**, **LabBatch**
(claimedByUserId). Locations include Store T, Store S, **Visual Inspection Bay**, RRTL, Mumbai/Delhi
retail, exhibition.

## 8. Pending / next

- **Named product types** (Trijuti, Gauri Shankar, Ganesh, Sawar…) — products that are a *named type*
  rather than a Mukhi number, through the whole pipeline (master with barcode code; procurement →
  inspection → RRTL → certificate "Product"). The client's sample cert is a **Trijuti**. *Needs from
  client: the card's physical size + the type list & each barcode code.*
- **RRTL**: Pack step (mark packed), Repackage.
- **Untouched**: Inter-office transfer (Mumbai→Delhi dispatch + inward acceptance), Exhibitions,
  POS/Billing, Reconciliation, Feedback automation, Reports, Audit, Users, Dashboard, Settings.

## 9. Stack
React 19 · Vite · TypeScript · Tailwind · React Router 7 · Recharts 2 · jsPDF + JsBarcode + qrcode ·
lucide-react · date-fns · nanoid. Production target: Supabase (repo layer is SQL-shaped; RLS mirrors RBAC).
