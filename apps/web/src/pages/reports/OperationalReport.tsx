import { useDb } from '@/data/store'
import { Card } from '@/components/ui'
import { operationalStats } from '@/lib/selectors'
import { Metric } from './widgets'

export default function OperationalReport() {
  const db = useDb()
  const ops = operationalStats(db)
  return (
    <Card className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
      <Metric label="Awaiting certification" value={ops.pendingCert} />
      <Metric label="Uninspected" value={ops.uninspected} />
      <Metric label="Transfers in transit" value={ops.pendingTransfers} />
      <Metric label="Bills with dues" value={ops.pendingDues} />
      <Metric label="Cheques to deposit" value={ops.pendingCheques} />
      <Metric label="Feedback pending" value={ops.pendingFeedback} />
    </Card>
  )
}
