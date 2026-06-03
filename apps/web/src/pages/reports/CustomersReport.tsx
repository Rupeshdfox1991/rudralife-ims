import { Link } from 'react-router-dom'
import { useDb } from '@/data/store'
import { Card } from '@/components/ui'
import { BarChartCard } from '@/components/Charts'
import { inr } from '@/lib/format'
import { customerStats } from '@/lib/selectors'
import { Users as UsersIcon } from 'lucide-react'
import { Title, Metric } from './widgets'

export default function CustomersReport() {
  const db = useDb()
  const cust = customerStats(db)

  return (
    <div className="space-y-4">
      <Card className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Total customers" value={cust.total} />
        <Metric label="VIP" value={cust.vip} />
        <Metric label="Repeat buyers" value={cust.repeat} />
        <Metric label="Negative feedback" value={cust.negative} tone="warn" />
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between mb-3">
          <Title icon={<UsersIcon size={15} />}>Top customers by lifetime value</Title>
          <Link to="/customers" className="text-xs text-brand-700 hover:underline">All customers →</Link>
        </div>
        {cust.ltv.filter((x) => x.spend > 0).length === 0 ? (
          <div className="text-sm text-ink-400">No sales yet.</div>
        ) : (
          <div className="grid lg:grid-cols-5 gap-4">
            <div className="lg:col-span-3">
              <BarChartCard data={cust.ltv.filter((x) => x.spend > 0).slice(0, 10).map((x) => ({ key: x.customer.name.split(' ').slice(0, 2).join(' '), value: x.spend }))} money height={260} />
            </div>
            <div className="lg:col-span-2 space-y-1.5">
              {cust.ltv.filter((x) => x.spend > 0).slice(0, 10).map((x, i) => {
                const dueTotal = db.sales.filter((s) => s.customerId === x.customer.id && s.kind !== 'credit_note').reduce((acc, sx) => acc + sx.dueTotal, 0)
                return (
                  <Link key={x.customer.id} to={`/customers/${x.customer.id}`} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-brand-50">
                    <span className={`grid place-items-center h-6 w-6 rounded-full text-[11px] font-bold ${i === 0 ? 'bg-amber-100 text-amber-700' : i === 1 ? 'bg-ink-100 text-ink-600' : i === 2 ? 'bg-orange-100 text-orange-700' : 'bg-ink-50 text-ink-500'}`}>{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-ink-800 truncate">{x.customer.name}</div>
                      <div className="text-[11px] text-ink-500">{x.orders} order{x.orders === 1 ? '' : 's'}{dueTotal > 0 ? ` · ${inr(dueTotal)} due` : ''}</div>
                    </div>
                    <div className="text-sm font-bold text-ink-900 tabular-nums shrink-0">{inr(x.spend)}</div>
                  </Link>
                )
              })}
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
