import { useDb } from '@/data/store'
import { BrokenProductsPanel } from '@/pages/Reports'

export default function BrokenReport() {
  const db = useDb()
  return <BrokenProductsPanel db={db} />
}
