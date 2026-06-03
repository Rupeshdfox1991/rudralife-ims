import { useDb } from '@/data/store'
import { GeoPanel } from '@/pages/Reports'

export default function GeoReport() {
  const db = useDb()
  return <GeoPanel db={db} />
}
