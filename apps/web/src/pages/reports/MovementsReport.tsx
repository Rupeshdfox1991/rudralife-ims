import { useDb } from '@/data/store'
import { MovementsPanel } from '@/pages/Reports'

export default function MovementsReport() {
  const db = useDb()
  return <MovementsPanel db={db} />
}
