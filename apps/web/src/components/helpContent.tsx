// ============================================================================
// Help content — single source of truth shared by the Help Hub (/help) and the
// Help Section pages (/help/:sectionId). 24 articles spread across 12 sections,
// each with title + JSX body + searchable tags.
//
// To add a new article: append an `HelpEntry` to ENTRIES. To add a new section:
// add to SECTION_META and update HelpSectionId. Article ids become URL anchor
// fragments — keep them stable for deep links to keep working.
// ============================================================================

import type { ReactNode } from 'react'
import {
  Sparkles, BookOpen, ScanLine, FlaskConical, Tent, Wallet, Users as UsersIcon,
  BarChart3, ShieldCheck, Lightbulb, MessageCircle, Store as StoreIcon,
} from 'lucide-react'

export type HelpSectionId = 'getting-started' | 'lifecycle' | 'inventory' | 'lab' | 'exhibitions' | 'stores' | 'pos' | 'customers' | 'reports' | 'admin' | 'faq' | 'contact'

export interface HelpEntry {
  id: string
  section: HelpSectionId
  title: string
  body: ReactNode
  tags: string[]   // lowercase keywords for search matching
}

export interface HelpSectionMeta {
  id: HelpSectionId
  label: string
  icon: ReactNode
  description: string   // 1-sentence preview rendered on the hub tile
  tint: string          // tailwind class set for the icon badge background
}

export const SECTION_META: HelpSectionMeta[] = [
  { id: 'getting-started', label: 'Getting started',    icon: <Sparkles size={18} />,    description: 'First steps, switching user, and a tour of the app.',                                 tint: 'bg-brand-50 text-brand-700' },
  { id: 'lifecycle',       label: 'Bead lifecycle',     icon: <BookOpen size={18} />,    description: 'How a Rudraksha travels from raw lot to customer puja.',                              tint: 'bg-emerald-50 text-emerald-700' },
  { id: 'inventory',       label: 'Inventory & procurement', icon: <ScanLine size={18} />, description: 'Record a procurement batch, manage NT stock, and transfer between locations.',     tint: 'bg-sky-50 text-sky-700' },
  { id: 'lab',             label: 'RRTL Lab',           icon: <FlaskConical size={18} />, description: 'Certification, grade conversion, and the repack station.',                          tint: 'bg-violet-50 text-violet-700' },
  { id: 'exhibitions',     label: 'Exhibitions',        icon: <Tent size={18} />,        description: 'Team roster + secret codes, inward acceptance, and on-site product creation.',       tint: 'bg-amber-50 text-amber-700' },
  { id: 'stores',          label: 'Retail stores',      icon: <StoreIcon size={18} />,   description: 'Delhi and future permanent outposts — inward + POS in one workspace.',               tint: 'bg-rose-50 text-rose-700' },
  { id: 'pos',             label: 'Point of sale',      icon: <Wallet size={18} />,      description: 'Channels, payments, returns, and find-bill follow-up.',                               tint: 'bg-orange-50 text-orange-700' },
  { id: 'customers',       label: 'Customers & ledger', icon: <UsersIcon size={18} />,   description: 'Per-customer full journey + master edits that don\'t disturb past bills.',            tint: 'bg-indigo-50 text-indigo-700' },
  { id: 'reports',         label: 'Reports & analytics',icon: <BarChart3 size={18} />,   description: 'Bead Passport, Mukhi Affinity, refunds, and aged-stock dashboards.',                  tint: 'bg-teal-50 text-teal-700' },
  { id: 'admin',           label: 'Admin & data import',icon: <ShieldCheck size={18} />, description: 'Legacy migration, invoice notifications, and operational settings.',                  tint: 'bg-ink-100 text-ink-700' },
  { id: 'faq',             label: 'FAQ & gotchas',      icon: <Lightbulb size={18} />,   description: 'Stale cache, hidden menu items, why Finalize is disabled, and other common issues.', tint: 'bg-yellow-50 text-yellow-700' },
  { id: 'contact',         label: 'Contact support',    icon: <MessageCircle size={18} />, description: 'Reach the DFOX MEDIA team if anything\'s blocking you.',                            tint: 'bg-fuchsia-50 text-fuchsia-700' },
]

export const ENTRIES: HelpEntry[] = [
  // -------- Getting started -----------------------------------------------
  {
    id: 'gs-welcome',
    section: 'getting-started',
    title: 'Welcome to Rudralife',
    body: (
      <>
        <p>Rudralife is a lifecycle ERP for Rudraksha — from procurement of raw lots all the way to the customer's puja-anniversary follow-up. Every certified bead carries a unique barcode and an immutable certificate; every state change is auditable.</p>
        <p className="mt-2">Use the sidebar to navigate. Founders see everything; other roles see a focused subset of pages and dashboard widgets based on their permissions.</p>
      </>
    ),
    tags: ['welcome', 'overview', 'intro', 'home'],
  },
  {
    id: 'gs-switch-user',
    section: 'getting-started',
    title: 'Switching demo user',
    body: (
      <p>Click your avatar (top right) → pick another team member from the demo user list. The whole app re-renders with that role's permissions and dashboard.</p>
    ),
    tags: ['login', 'switch', 'demo', 'user'],
  },

  // -------- Bead lifecycle -------------------------------------------------
  {
    id: 'lf-pipeline',
    section: 'lifecycle',
    title: 'The full bead pipeline',
    body: (
      <ol className="list-decimal pl-5 space-y-1">
        <li><strong>Procurement</strong> — purchase batch + lots (Mukhi-grouped raw stock) arrive at Store T (founder vault) or Store S (warehouse).</li>
        <li><strong>Visual inspection</strong> — store sends lots to the inspection bay; rejects go back to the vendor.</li>
        <li><strong>RRTL lab</strong> — one bead at a time is tested and certified. Auto-packed at certification (sealed pouch + cert card).</li>
        <li><strong>Mumbai Main Store</strong> — certified beads land here as <em>sellable</em>.</li>
        <li><strong>Transfer Out</strong> — dispatched to exhibition or retail store (Delhi etc.); requires acceptance with the recommender's secret code.</li>
        <li><strong>POS / Sale</strong> — sold to a customer via walk-in, website, exhibition, or store POS.</li>
        <li><strong>Feedback</strong> — automated 45-day customer follow-up.</li>
      </ol>
    ),
    tags: ['pipeline', 'lifecycle', 'flow', 'stages'],
  },
  {
    id: 'lf-passport',
    section: 'lifecycle',
    title: 'Bead Passport — see the whole journey',
    body: (
      <p>Reports → Bead Passport → "Single bead" tab → scan or type the barcode. Returns the full provenance + age timeline (procurement → cert → dispatches → sale → customer). The "Aged stock" toggle buckets unsold beads by days-since-tested; "Sold beads" lists every bead that's been sold.</p>
    ),
    tags: ['passport', 'bead', 'history', 'lifecycle', 'aged', 'sold'],
  },

  // -------- Inventory & procurement ---------------------------------------
  {
    id: 'inv-procurement',
    section: 'inventory',
    title: 'Record a new procurement batch',
    body: (
      <p>Procurement → "+ New batch" → enter vendor, date, batch code, and the lot lines (Mukhi + quantity + purchase price + destination store T/S). Optional split across T &amp; S happens at the line level. Cost prices are visible only to founders (<code>costs.view</code> perm).</p>
    ),
    tags: ['procurement', 'batch', 'vendor', 'inward', 'new'],
  },
  {
    id: 'inv-non-tested',
    section: 'inventory',
    title: 'NT (Non-Tested) view',
    body: (
      <p>RAW - Non-Tested (NT) page shows all uncertified stock grouped by destination store (T / S / Unassigned / In inspection / RRTL). Drill into a bucket to see the underlying lots; assign unassigned stock to Store T or S inline before sending it for inspection.</p>
    ),
    tags: ['nt', 'non-tested', 'raw', 'uncertified', 'inspection'],
  },
  {
    id: 'inv-transfer',
    section: 'inventory',
    title: 'Transfer Out / Transfer In',
    body: (
      <>
        <p><strong>Transfer Out</strong> — pick destination (Delhi store or any non-closed exhibition); scan / type each bead barcode → fires a Dispatch. Exhibition / store recommender accepts inward with their secret code.</p>
        <p className="mt-2"><strong>Transfer In</strong> — Mumbai takes back unsold stock returning from an exhibition or another retail store. Also handles in-transit recall: a reserved bead in a pending dispatch can be pulled back before the recommender accepts.</p>
      </>
    ),
    tags: ['transfer', 'out', 'in', 'dispatch', 'recall', 'return'],
  },

  // -------- RRTL Lab ------------------------------------------------------
  {
    id: 'lab-certify',
    section: 'lab',
    title: 'Certify a bead',
    body: (
      <p>RRTL Lab → claim a lab batch → certify one bead at a time. Capture the cert card fields (Product / Authentication / Origin / Shape / Weight / Specification / Compartments) + the actual + X-ray images. Price comes from the SKU master, not entered here. <strong>Packing is automatic</strong> at certification — RRTL packs each bead the instant they certify it.</p>
    ),
    tags: ['certify', 'lab', 'rrtl', 'test', 'cert'],
  },
  {
    id: 'lab-convert',
    section: 'lab',
    title: 'Convert grade',
    body: (
      <p>Lab page → Convert grade card → scan a certified bead → pick the new grade. Barcode stays the same; price updates from the new grade's SKU master. Available to both Lab and Store teams via the <code>combination.manage</code> perm.</p>
    ),
    tags: ['convert', 'grade', 'regrade', 'size'],
  },
  {
    id: 'lab-repack',
    section: 'lab',
    title: 'Repack a bead',
    body: (
      <p>Lab page → Repack station (rose-tinted card) → scan a bead, enter a reason (damaged pouch / cert reprint / store-transfer relabel) → audited. The Bead Passport timeline shows every re-pack event with the reason.</p>
    ),
    tags: ['repack', 'pack', 'pouch', 'relabel'],
  },

  // -------- Exhibitions ----------------------------------------------------
  {
    id: 'ex-team',
    section: 'exhibitions',
    title: 'Exhibition team & secret codes',
    body: (
      <p>Each exhibition has rostered recommenders, accountants, mala makers, helpers, and optional "other" roles. The super admin sets a per-recommender <em>secret code</em> that gates inward acceptance, bill edits, and returns. Recommenders see the status but can't rotate their own code.</p>
    ),
    tags: ['exhibition', 'team', 'roster', 'code', 'secret'],
  },
  {
    id: 'ex-inward',
    section: 'exhibitions',
    title: 'Accept incoming dispatch',
    body: (
      <p>Exhibition detail → Dispatches tab → tap a pending dispatch → scan each incoming barcode (matched items auto-tick) → enter the recommender's secret code → Accept. Anything not scanned stays at Mumbai (marked missing).</p>
    ),
    tags: ['inward', 'accept', 'dispatch', 'scan', 'incoming'],
  },
  {
    id: 'ex-products',
    section: 'exhibitions',
    title: 'Build / break products on-site',
    body: (
      <p>Exhibition detail → Products tab → "Create product" pairs a Bandh SKU with free on-site beads to build a finished standalone product (Saraswati Bandh etc.); "Break" decomposes a broken product back into individual beads still on-site. Convert grade also available here.</p>
    ),
    tags: ['products', 'bandh', 'create', 'break', 'on-site'],
  },

  // -------- Retail stores --------------------------------------------------
  {
    id: 'st-overview',
    section: 'stores',
    title: 'Retail outpost workspace',
    body: (
      <p>Stores → pick your store (Delhi etc.) → 3 tabs: <strong>Stock</strong> (on-site sellable inventory), <strong>Inward</strong> (scan-driven dispatch acceptance, password gated), <strong>POS</strong> (locked to that store's stock). Same model as Exhibitions but for permanent outposts.</p>
    ),
    tags: ['store', 'delhi', 'retail', 'outpost'],
  },

  // -------- Point of sale --------------------------------------------------
  {
    id: 'pos-channels',
    section: 'pos',
    title: 'Channels — Walk-in / Website / Exhibition',
    body: (
      <>
        <p><strong>Channel</strong> sits at the top of /pos. Picking it changes the bill-number prefix (BILL-MUM / BILL-WEB / BILL-&lt;exh&gt;) and the recommender picker rules:</p>
        <ul className="list-disc pl-5 mt-1.5 space-y-0.5">
          <li><strong>Walk-in</strong> — recommender picker required (office rule: every walk-in goes through a recommender).</li>
          <li><strong>Website</strong> — Order ID required, recommender optional ("Direct sale" default), payment modes switch to Razorpay / PayPal / Bank transfer.</li>
          <li><strong>Exhibition</strong> — picker shows only rostered recommenders; required when 2+ rostered.</li>
        </ul>
      </>
    ),
    tags: ['pos', 'channel', 'walk-in', 'website', 'exhibition', 'recommender'],
  },
  {
    id: 'pos-payments',
    section: 'pos',
    title: 'Cheque clearance & receive payment',
    body: (
      <p>Bill Detail → Payments table. Each pending cheque row has "Mark cleared" + "Mark bounced" buttons. While the bill has a due, a prominent "Receive payment" button records a follow-up payment. Find a customer's open bill from any POS via the "Receive payment" search widget.</p>
    ),
    tags: ['cheque', 'cleared', 'bounced', 'payment', 'receive', 'due'],
  },
  {
    id: 'pos-returns',
    section: 'pos',
    title: 'Returns and credit notes',
    body: (
      <p>Bill Detail → "Return / Refund" → pick per-line quantities + refund mode + reason + recommender secret code → creates a linked Credit Note. Returned beads flip back to sellable at the original store. Refunds appear in Reconciliation → Refunds and net out of the customer's lifetime spend.</p>
    ),
    tags: ['return', 'refund', 'credit note', 'cn'],
  },

  // -------- Customers ------------------------------------------------------
  {
    id: 'cust-ledger',
    section: 'customers',
    title: 'Customer ledger (/customers/:id)',
    body: (
      <p>Click any customer's row → full ledger with lifetime spend (net of refunds), purchase count, primary recommender, per-channel + per-recommender breakdowns, every bill chronologically, and a Refunds section listing any linked credit notes.</p>
    ),
    tags: ['customer', 'ledger', 'lifetime', 'spend', 'history'],
  },
  {
    id: 'cust-master',
    section: 'customers',
    title: 'Updating the master record',
    body: (
      <p>Customers list → click row → "Edit details" (admin only). Past bills keep their frozen customerSnapshot — edits don't retroactively change history. Phone / email dedup is by digits-only / case-insensitive.</p>
    ),
    tags: ['master', 'edit', 'customer', 'update'],
  },

  // -------- Reports --------------------------------------------------------
  {
    id: 'rep-passport',
    section: 'reports',
    title: 'Bead Passport (3 modes)',
    body: (
      <p>Reports → Bead Passport → toggle between <em>Single bead</em> (scan a barcode → full timeline), <em>Aged stock</em> (unsold beads bucketed by days-since-tested, 0–30 / 30–90 / 90–180 / 180+), and <em>Sold beads</em> (ledger of every sold bead with click-through to the customer).</p>
    ),
    tags: ['passport', 'aged', 'sold', 'bead', 'report'],
  },
  {
    id: 'rep-affinity',
    section: 'reports',
    title: 'Customer Mukhi Affinity',
    body: (
      <p>Reports → Customer Affinity → group customers by which Mukhi they've purchased (by individual Mukhi or by range 1-5 / 5-10 / 10-14 / 14+). Each bucket has a CSV download for marketing campaigns. Ranges are inclusive at both ends — a 5 Mukhi buyer appears in both "1-5" and "5-10".</p>
    ),
    tags: ['affinity', 'mukhi', 'marketing', 'csv', 'campaign'],
  },

  // -------- Admin & data import -------------------------------------------
  {
    id: 'admin-import',
    section: 'admin',
    title: 'Importing legacy customers / beads',
    body: (
      <>
        <p>Legacy data import → pick Customers or Beads tab → Download template CSV → fill it from your existing system → upload → preview → Import. Beads keep their foreign barcodes (existing printed labels still scan).</p>
        <p className="mt-2">Every import is undo-able from the history panel below (most recent batch only). Beads land at Mumbai Main Store as sellable; synthetic Vendor / Batch / per-Mukhi Lot anchors are created automatically.</p>
      </>
    ),
    tags: ['import', 'csv', 'migration', 'legacy', 'undo'],
  },
  {
    id: 'admin-notifications',
    section: 'admin',
    title: 'Sending invoice via WhatsApp / Email',
    body: (
      <p>Bill Detail header → "Send invoice" → pick WhatsApp or Email → confirms send. Phase 1 uses a mock provider; the real AiSensy / DoubleTick.io / Gmail integration plugs in by swapping <code>getProvider()</code> in <code>lib/notifications.ts</code> after the app is hosted.</p>
    ),
    tags: ['whatsapp', 'email', 'notification', 'send', 'invoice'],
  },

  // -------- FAQ / gotchas --------------------------------------------------
  {
    id: 'faq-cache',
    section: 'faq',
    title: '"I can\'t see my latest changes"',
    body: (
      <p>The app is local-first — your browser holds the data in <code>localStorage</code>. After a seed bump or any structural change, do <strong>Settings → Reset to demo</strong>, or hard-refresh (⌘⇧R / Ctrl+Shift+R). Stale cache is the most common gotcha.</p>
    ),
    tags: ['stale', 'cache', 'localstorage', 'reset', 'refresh'],
  },
  {
    id: 'faq-perm',
    section: 'faq',
    title: '"I can\'t see a menu item / page"',
    body: (
      <p>Pages and dashboard widgets are permission-gated. Check the role's perm set in <code>src/lib/rbac.ts</code>. Recommenders see Exhibitions + POS + their store; lab team sees RRTL + inventory; founders see everything.</p>
    ),
    tags: ['perm', 'permission', 'hidden', 'menu', 'access'],
  },
  {
    id: 'faq-walkin',
    section: 'faq',
    title: '"Finalize is disabled — why?"',
    body: (
      <ul className="list-disc pl-5 space-y-0.5">
        <li>No customer picked (look up by phone / email at the top).</li>
        <li>Cart is empty.</li>
        <li>Walk-in channel: recommender picker is empty (office rule — required).</li>
        <li>Website channel: order id is empty (required).</li>
        <li>Exhibition channel with 2+ rostered recommenders: picker is empty.</li>
        <li>Exhibition is closed (super admin re-opens it).</li>
      </ul>
    ),
    tags: ['finalize', 'disabled', 'blocked', 'pos', 'gate'],
  },
  {
    id: 'faq-hv',
    section: 'faq',
    title: '"Why are high-value beads at Store T only?"',
    body: (
      <p>14 Mukhi+ stock is automatically tagged <code>highValue</code> and stays in founder custody (Store T — Founder Vault). The founder is the custodian; transfers out of T require explicit founder action.</p>
    ),
    tags: ['high-value', 'vault', '14 mukhi', 'founder'],
  },

  // -------- Contact --------------------------------------------------------
  {
    id: 'contact',
    section: 'contact',
    title: 'Need more help?',
    body: (
      <>
        <p>Reach out to the DFOX MEDIA team that built this for you:</p>
        <ul className="list-disc pl-5 mt-1.5 space-y-0.5">
          <li>Email: <a className="text-brand-700 hover:underline" href="mailto:sachin@dfoxmedia.com">sachin@dfoxmedia.com</a></li>
          <li>Phone / WhatsApp: <a className="text-brand-700 hover:underline" href="tel:+918898002303"><strong>+91 88980 02303</strong></a></li>
        </ul>
        <p className="mt-2 text-[11px] text-ink-400">In production, this would also link to a ticketing portal.</p>
      </>
    ),
    tags: ['contact', 'support', 'help', 'phone', 'email'],
  },
]

/** Count of articles in a given section — used by the hub tile chip. */
export function countBySection(sectionId: HelpSectionId): number {
  return ENTRIES.filter((e) => e.section === sectionId).length
}

/** Search helper used by both Hub (filters tiles) and Section (filters articles). */
export function searchEntries(query: string): HelpEntry[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const tokens = q.split(/\s+/)
  return ENTRIES.filter((e) => {
    const haystack = `${e.title.toLowerCase()} ${e.tags.join(' ').toLowerCase()} ${e.section}`
    return tokens.every((tok) => haystack.includes(tok))
  })
}
