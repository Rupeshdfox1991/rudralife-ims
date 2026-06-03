import { useDb } from '@/data/store'
import { AffinityPanel } from '@/pages/Reports'

export default function AffinityReport() {
  const db = useDb()
  return <AffinityPanel db={db} />
}
