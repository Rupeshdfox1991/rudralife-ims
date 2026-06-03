import { useEffect, useRef, useState } from 'react'
import { barcodeDataUrl, qrDataUrl } from '@/lib/barcode'

export function BarcodeImg({ value, className }: { value: string; className?: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    try {
      setUrl(barcodeDataUrl(value))
    } catch {
      setUrl('')
    }
  }, [value])
  if (!url) return <code className="text-xs">{value}</code>
  return <img src={url} alt={value} className={className} />
}

export function QrImg({ value, size = 120, className }: { value: string; size?: number; className?: string }) {
  const [url, setUrl] = useState('')
  const ref = useRef(value)
  ref.current = value
  useEffect(() => {
    let alive = true
    qrDataUrl(value).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [value])
  if (!url) return <div className="bg-ink-100 rounded" style={{ width: size, height: size }} />
  return <img src={url} alt={`QR ${value}`} width={size} height={size} className={className} />
}
