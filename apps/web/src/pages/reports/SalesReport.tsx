import { useDb } from '@/data/store'
import { Card } from '@/components/ui'
import { BarChartCard } from '@/components/Charts'
import { compactInr } from '@/lib/format'
import { salesStats, userName } from '@/lib/selectors'
import { TrendingUp } from 'lucide-react'
import { Title, Metric } from './widgets'

export default function SalesReport() {
  const db = useDb()
  const sales = salesStats(db)

  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <Card className="p-4"><Title icon={<TrendingUp size={15} />}>Revenue by Mukhi</Title><BarChartCard data={sales.byMukhi} money /></Card>
      <Card className="p-4"><Title icon={<TrendingUp size={15} />}>Revenue by recommender</Title><BarChartCard data={sales.byRecommender.map((r) => ({ key: userName(db, r.key).split(' ')[0], value: r.value }))} money /></Card>
      <Card className="p-4 lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Revenue" value={compactInr(sales.revenue)} />
        <Metric label="Collected" value={compactInr(sales.collected)} />
        <Metric label="Dues" value={compactInr(sales.dues)} />
        <Metric label="Combo vs loose" value={`${compactInr(sales.comboRevenue)} / ${compactInr(sales.looseRevenue)}`} />
      </Card>
    </div>
  )
}
