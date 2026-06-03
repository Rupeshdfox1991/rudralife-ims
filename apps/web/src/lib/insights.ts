import type { Database } from './types'
import { inventoryStats, riskStats, salesStats, customerStats } from './selectors'
import { compactInr, daysBetween, nowISO } from './format'
import { AGING_DAYS } from './selectors'

export type Severity = 'info' | 'warn' | 'critical'
export interface Insight {
  id: string
  severity: Severity
  category: 'fraud' | 'anomaly' | 'forecast' | 'aging_stock' | 'performance'
  title: string
  detail: string
}

// Heuristic intelligence layer. Same surface a future ML model would expose,
// so swapping in real models later is a drop-in.
export function computeInsights(db: Database): Insight[] {
  const out: Insight[] = []
  const inv = inventoryStats(db)
  const risk = riskStats(db)
  const sales = salesStats(db)
  const cust = customerStats(db)

  // Dead-stock prediction
  if (inv.deadStockCount > 0 || inv.agingCount > 0) {
    const agingValue = db.beads
      .filter((b) => b.state === 'sellable' && daysBetween(b.createdAt, nowISO()) >= AGING_DAYS)
      .reduce((s, b) => s + (b.price ?? b.costValue), 0)
    out.push({
      id: 'aging_stock', severity: inv.deadStockCount > 0 ? 'warn' : 'info', category: 'aging_stock',
      title: `${inv.agingCount} beads aging beyond ${AGING_DAYS} days`,
      detail: `${compactInr(agingValue)} of capital is slow-moving. Consider promotions, bundling into combinations, or redistributing to higher-traffic exhibitions.`,
    })
  }

  // Fraud / anomaly — concentrated losses
  const lossByStaff = new Map<string, number>()
  db.discrepancies.forEach((d) => { if (d.responsibleUserId) lossByStaff.set(d.responsibleUserId, (lossByStaff.get(d.responsibleUserId) ?? 0) + 1) })
  const worst = [...lossByStaff.entries()].sort((a, b) => b[1] - a[1])[0]
  if (worst && worst[1] >= 2) {
    const name = db.users.find((u) => u.id === worst[0])?.name ?? 'A staff member'
    out.push({ id: 'fraud_staff', severity: 'critical', category: 'fraud', title: 'Loss concentration detected', detail: `${name} is linked to ${worst[1]} missing/broken incidents — recommend an audit of their custody chain.` })
  }
  if (risk.editedBills >= 1) {
    out.push({ id: 'edit_anomaly', severity: risk.editedBills >= 3 ? 'warn' : 'info', category: 'anomaly', title: `${risk.editedBills} bill(s) edited post-finalization`, detail: 'All edits are approval-gated and logged. Review the audit trail if edit frequency is unusual for a recommender.' })
  }
  if (risk.pendingCheques > 0) {
    out.push({ id: 'cheque_risk', severity: 'warn', category: 'anomaly', title: `${risk.pendingCheques} cheque(s) awaiting clearance`, detail: 'Track deposit dates to avoid credit-aging surprises; flag any cheque overdue past its deposit date.' })
  }

  // Recommender performance
  if (sales.byRecommender.length) {
    const top = sales.byRecommender[0]
    const name = db.users.find((u) => u.id === top.key)?.name ?? '—'
    out.push({ id: 'top_rec', severity: 'info', category: 'performance', title: `Top recommender: ${name}`, detail: `${compactInr(top.value)} in attributed revenue. Replicate their combination-recommendation patterns across other exhibitions.` })
  }

  // Forecast — restock the best-selling Mukhi
  if (sales.byMukhi.length) {
    const top = sales.byMukhi[0]
    out.push({ id: 'forecast', severity: 'info', category: 'forecast', title: `Restock signal: ${top.key}`, detail: `${top.key} is the highest-grossing line. Sellable stock is thin relative to velocity — schedule procurement to avoid stockouts at upcoming exhibitions.` })
  }

  // VIP nurture
  if (cust.negative > 0) {
    out.push({ id: 'sentiment', severity: 'warn', category: 'performance', title: `${cust.negative} customer(s) left negative feedback`, detail: 'Prioritize recommender follow-up; unresolved negative sentiment correlates with churn and refund requests.' })
  }

  return out
}
