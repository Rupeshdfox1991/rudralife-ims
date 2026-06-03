import { useDb } from '@/data/store'
import { Card } from '@/components/ui'
import { BarChartCard, DonutCard } from '@/components/Charts'
import { compactInr } from '@/lib/format'
import { BEAD_STATE_META } from '@/lib/stateMachine'
import type { BeadState } from '@/lib/types'
import { inventoryStats, locationStock } from '@/lib/selectors'
import { Boxes } from 'lucide-react'
import { Title, Metric } from './widgets'

export default function InventoryReport() {
  const db = useDb()
  const inv = inventoryStats(db)
  const stateData = (Object.keys(BEAD_STATE_META) as BeadState[])
    .map((s) => ({ key: BEAD_STATE_META[s].label, value: inv.byState[s] ?? 0 }))
    .filter((d) => d.value > 0)

  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <Card className="p-4"><Title icon={<Boxes size={15} />}>By lifecycle state</Title><BarChartCard data={stateData} /></Card>
      <Card className="p-4"><Title icon={<Boxes size={15} />}>Stock value by location</Title><DonutCard data={locationStock(db).filter((l) => l.value > 0).map((l) => ({ key: l.location.code, value: l.value }))} money /></Card>
      <Card className="p-4 lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Total beads" value={inv.totalBeads} />
        <Metric label="Sellable value" value={compactInr(inv.sellableValue)} />
        <Metric label="High-value holdings" value={compactInr(inv.highValueAmount)} />
        <Metric label="Aging stock" value={inv.agingCount} />
      </Card>
    </div>
  )
}
