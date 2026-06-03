import { useDb } from '@/data/store'
import { Card } from '@/components/ui'
import { inr } from '@/lib/format'
import { riskStats } from '@/lib/selectors'
import { Metric } from './widgets'

export default function RiskReport() {
  const db = useDb()
  const risk = riskStats(db)
  return (
    <Card className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
      <Metric label="Missing beads" value={risk.missingCount} tone="bad" />
      <Metric label="Broken / damaged" value={risk.brokenCount} tone="bad" />
      <Metric label="Value at risk" value={inr(risk.lossValue)} tone="bad" />
      <Metric label="Open discrepancies" value={risk.openDiscrepancies} tone="warn" />
      <Metric label="Edited bills" value={risk.editedBills} tone="warn" />
      <Metric label="Pending cheques" value={risk.pendingCheques} tone="warn" />
    </Card>
  )
}
