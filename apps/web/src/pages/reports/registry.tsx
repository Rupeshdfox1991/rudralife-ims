import { lazy, type ComponentType, type ReactNode } from 'react'
import { Sparkles, TrendingUp, Boxes, Users as UsersIcon, FlaskConical, ScanLine, Receipt, MapPin, Unlink, Target, AlertTriangle, ClipboardList, BadgeCheck, ClipboardCheck, Send, Globe } from 'lucide-react'
import type { Permission } from '@rudralife/shared/rbac'

const InventoryReport = lazy(() => import('./InventoryReport'))
const SalesReport = lazy(() => import('./SalesReport'))
const RiskReport = lazy(() => import('./RiskReport'))
const CustomersReport = lazy(() => import('./CustomersReport'))
const OperationalReport = lazy(() => import('./OperationalReport'))
const InsightsReport = lazy(() => import('./InsightsReport'))
const PassportReport = lazy(() => import('./PassportReport'))
const MovementsReport = lazy(() => import('./MovementsReport'))
const BrokenReport = lazy(() => import('./BrokenReport'))
const AffinityReport = lazy(() => import('./AffinityReport'))
const TestingReport = lazy(() => import('./TestingReport'))
const RecommendersReport = lazy(() => import('./RecommendersReport'))
const InspectionActivityReport = lazy(() => import('./InspectionActivityReport'))
const AwayFromMumbaiReport = lazy(() => import('./AwayFromMumbaiReport'))
const GeoReport = lazy(() => import('./GeoReport'))

export type ReportCategoryId = 'sales' | 'stock' | 'customers' | 'ops' | 'intelligence'

export interface ReportCategoryMeta {
  id: ReportCategoryId
  label: string
  blurb: string
  tint: { bg: string; ring: string; text: string }
}

export const CATEGORIES: ReportCategoryMeta[] = [
  {
    id: 'sales',
    label: 'Sales & Revenue',
    blurb: 'Top lines, channel performance, and product mix.',
    tint: { bg: 'bg-emerald-50', ring: 'ring-emerald-200', text: 'text-emerald-700' },
  },
  {
    id: 'stock',
    label: 'Inventory & Stock',
    blurb: 'Lifecycle, age, and movement of every bead.',
    tint: { bg: 'bg-sky-50', ring: 'ring-sky-200', text: 'text-sky-700' },
  },
  {
    id: 'customers',
    label: 'Customer Intelligence',
    blurb: 'Who buys, what they hold, and where to focus marketing.',
    tint: { bg: 'bg-violet-50', ring: 'ring-violet-200', text: 'text-violet-700' },
  },
  {
    id: 'ops',
    label: 'Operations & Risk',
    blurb: 'Pipeline health, exception queues, and value at risk.',
    tint: { bg: 'bg-amber-50', ring: 'ring-amber-200', text: 'text-amber-700' },
  },
  {
    id: 'intelligence',
    label: 'AI Intelligence',
    blurb: 'Automated alerts and pattern detection over your live data.',
    tint: { bg: 'bg-brand-50', ring: 'ring-brand-200', text: 'text-brand-700' },
  },
]

export interface ReportDef {
  id: string
  title: string
  blurb: string
  icon: ReactNode
  category: ReportCategoryId
  perms?: Permission[]
  Component: ComponentType
  keywords?: string[]
}

const ICON_SZ = 16

export const REPORTS: ReportDef[] = [
  // ─── Sales & Revenue ────────────────────────────────────────────────────────
  {
    id: 'sales',
    title: 'Sales overview',
    blurb: 'Revenue, dues, collected and Mukhi split — by recommender at a glance.',
    icon: <TrendingUp size={ICON_SZ} />,
    category: 'sales',
    Component: SalesReport,
    keywords: ['revenue', 'collected', 'dues', 'invoice', 'channel', 'recommender'],
  },
  {
    id: 'recommenders',
    title: 'Recommender performance',
    blurb: 'Bills, beads, customers, feedback per recommender — month by month.',
    icon: <BadgeCheck size={ICON_SZ} />,
    category: 'sales',
    Component: RecommendersReport,
    keywords: ['commission', 'feedback', 'staff', 'team'],
  },
  {
    id: 'broken',
    title: 'Broken products',
    blurb: 'Every broken combination, with the live fate of each released component.',
    icon: <Unlink size={ICON_SZ} />,
    category: 'sales',
    Component: BrokenReport,
    keywords: ['broken', 'split', 'combinations', 'bandh'],
  },

  // ─── Inventory & Stock ──────────────────────────────────────────────────────
  {
    id: 'inventory',
    title: 'Inventory overview',
    blurb: 'Stock by lifecycle state, value by location, ageing snapshot.',
    icon: <Boxes size={ICON_SZ} />,
    category: 'stock',
    Component: InventoryReport,
    keywords: ['stock', 'location', 'sellable', 'value', 'aging'],
  },
  {
    id: 'passport',
    title: 'Bead passport',
    blurb: 'Scan a barcode — see full provenance, age, lifecycle, and sale.',
    icon: <ScanLine size={ICON_SZ} />,
    category: 'stock',
    Component: PassportReport,
    keywords: ['provenance', 'lineage', 'aged', 'sold beads', 'cert', 'lot'],
  },
  {
    id: 'movements',
    title: 'Bead movements',
    blurb: 'Round-trips, multi-trip beads, in-motion stock — pinpoint stale travellers.',
    icon: <MapPin size={ICON_SZ} />,
    category: 'stock',
    Component: MovementsReport,
    keywords: ['travel', 'transfer', 'dispatch', 'round trip', 'tracked'],
  },
  {
    id: 'away-from-mumbai',
    title: 'Stock away from Mumbai',
    blurb: 'Every bead outside Mumbai — in transit, at expos, at stores, flagged.',
    icon: <Send size={ICON_SZ} />,
    category: 'stock',
    Component: AwayFromMumbaiReport,
    keywords: ['transit', 'dispatched', 'outpost', 'in flight', 'where is', 'location'],
  },

  // ─── Customer Intelligence ──────────────────────────────────────────────────
  {
    id: 'customers',
    title: 'Customer overview',
    blurb: 'Total / repeat / VIP, top customers by lifetime spend with dues callouts.',
    icon: <UsersIcon size={ICON_SZ} />,
    category: 'customers',
    Component: CustomersReport,
    keywords: ['ltv', 'lifetime', 'vip', 'repeat', 'top customers'],
  },
  {
    id: 'affinity',
    title: 'Mukhi affinity',
    blurb: 'Who owns what Mukhi, grouped for targeted marketing campaigns.',
    icon: <Target size={ICON_SZ} />,
    category: 'customers',
    Component: AffinityReport,
    keywords: ['marketing', 'segment', 'campaign', 'mukhi'],
  },
  {
    id: 'geo',
    title: 'Geo marketing list',
    blurb: 'Customers grouped by Country or City — download a CSV per bucket for targeted campaigns.',
    icon: <Globe size={ICON_SZ} />,
    category: 'customers',
    Component: GeoReport,
    keywords: ['country', 'city', 'location', 'marketing', 'campaign', 'csv', 'export', 'download', 'segment'],
  },

  // ─── Operations & Risk ──────────────────────────────────────────────────────
  {
    id: 'risk',
    title: 'Risk dashboard',
    blurb: 'Missing, broken, value at risk, open discrepancies, pending cheques.',
    icon: <AlertTriangle size={ICON_SZ} />,
    category: 'ops',
    Component: RiskReport,
    keywords: ['missing', 'broken', 'damaged', 'fraud', 'cheque', 'edit'],
  },
  {
    id: 'operational',
    title: 'Operational pulse',
    blurb: 'Pipeline queues — awaiting cert, uninspected, transfers, dues, feedback.',
    icon: <ClipboardList size={ICON_SZ} />,
    category: 'ops',
    Component: OperationalReport,
    keywords: ['queue', 'pipeline', 'workload', 'transit'],
  },
  {
    id: 'testing',
    title: 'RRTL testing',
    blurb: 'Per-tester throughput over any date range — accept vs reject, batches.',
    icon: <FlaskConical size={ICON_SZ} />,
    category: 'ops',
    Component: TestingReport,
    keywords: ['lab', 'cert', 'rrtl', 'throughput', 'tester'],
  },
  {
    id: 'inspection',
    title: 'Visual inspection',
    blurb: 'Inspector throughput, vendor-rejection rates, request-level outcomes.',
    icon: <ClipboardCheck size={ICON_SZ} />,
    category: 'ops',
    Component: InspectionActivityReport,
    keywords: ['inspect', 'visual', 'bay', 'vendor return', 'quality'],
  },

  // ─── AI Intelligence ────────────────────────────────────────────────────────
  {
    id: 'insights',
    title: 'AI insights',
    blurb: 'Automated alerts — ageing, anomalies, dues, unusual activity.',
    icon: <Sparkles size={ICON_SZ} />,
    category: 'intelligence',
    Component: InsightsReport,
    keywords: ['alerts', 'anomaly', 'ai', 'recommendations'],
  },
]

export const REPORT_BY_ID: Record<string, ReportDef> = Object.fromEntries(REPORTS.map((r) => [r.id, r]))

export function reportsForCategory(id: ReportCategoryId): ReportDef[] {
  return REPORTS.filter((r) => r.category === id)
}

/** Light search — matches title, blurb, keywords, category. Order-preserving. */
export function searchReports(q: string): ReportDef[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return REPORTS
  return REPORTS.filter((r) => {
    const cat = CATEGORIES.find((c) => c.id === r.category)?.label.toLowerCase() ?? ''
    const hay = `${r.title} ${r.blurb} ${cat} ${(r.keywords ?? []).join(' ')}`.toLowerCase()
    return needle.split(/\s+/).every((tok) => hay.includes(tok))
  })
}
