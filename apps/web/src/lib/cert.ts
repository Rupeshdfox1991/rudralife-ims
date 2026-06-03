import { jsPDF } from 'jspdf'
import type { Database, ID } from './types'
import { qrDataUrl, barcodeDataUrl } from './barcode'
import { formatDate } from './format'

// Generate and download an RRTL authenticity certificate PDF for a bead.
export async function generateCertificatePdf(db: Database, beadId: ID): Promise<void> {
  const bead = db.beads.find((b) => b.id === beadId)
  if (!bead) return
  const cert = db.certificates.find((c) => c.id === bead.certificateId)
  const vendor = db.vendors.find((v) => v.id === bead.vendorId)

  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const M = 48

  // Header band
  doc.setFillColor(194, 87, 22)
  doc.rect(0, 0, W, 96, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(22)
  doc.text('RUDRALIFE', M, 46)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(11)
  doc.text('RRTL Certification Laboratory — Certificate of Authenticity', M, 66)
  doc.setFontSize(9)
  doc.text(cert?.certNo ?? '—', W - M, 46, { align: 'right' })

  // Title
  doc.setTextColor(15, 23, 42)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.text(`${bead.mukhi} Mukhi Rudraksha`, M, 150)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(11)
  doc.setTextColor(97, 112, 141)
  doc.text(`Size: ${bead.sizeTier}`, M, 170)

  // QR + barcode
  try {
    const qr = await qrDataUrl(bead.barcode)
    doc.addImage(qr, 'PNG', W - M - 96, 120, 96, 96)
  } catch { /* skip */ }
  try {
    const bc = barcodeDataUrl(bead.barcode)
    doc.addImage(bc, 'PNG', M, 184, 220, 56)
  } catch { /* skip */ }

  // Parameter table
  const rows: [string, string][] = [
    ['Asset ID', bead.barcode],
    ['Weight', cert?.params.weightGrams ? `${cert.params.weightGrams} g` : '—'],
    ['Diameter', cert?.params.diameterMm ? `${cert.params.diameterMm} mm` : '—'],
    ['Faces (Mukhi)', String(cert?.params.faces ?? bead.mukhi)],
    ['Origin', cert?.params.origin ?? '—'],
    ['Authenticity', cert?.params.authenticity ?? 'genuine'],
    // Show ONLY the vendor code on the printed cert — the customer receives
    // this card and the founder doesn't want supplier names leaking to buyers.
    // Founder still sees the full name in the in-app Bead Passport / Procurement.
    ['Source vendor', vendor?.code ?? '—'],
    ['Issued', cert ? formatDate(cert.issuedAt) : '—'],
  ]
  let y = 280
  doc.setFontSize(10)
  rows.forEach((r, i) => {
    if (i % 2 === 0) {
      doc.setFillColor(246, 247, 249)
      doc.rect(M, y - 13, W - M * 2, 22, 'F')
    }
    doc.setTextColor(97, 112, 141)
    doc.text(r[0], M + 8, y)
    doc.setTextColor(15, 23, 42)
    doc.setFont('helvetica', 'bold')
    doc.text(r[1], W - M - 8, y, { align: 'right' })
    doc.setFont('helvetica', 'normal')
    y += 22
  })

  if (cert?.params.xrayObservations) {
    y += 14
    doc.setTextColor(97, 112, 141)
    doc.text('X-ray observations', M, y)
    y += 16
    doc.setTextColor(15, 23, 42)
    doc.text(doc.splitTextToSize(cert.params.xrayObservations, W - M * 2), M, y)
  }

  // Footer
  doc.setFontSize(8)
  doc.setTextColor(150, 160, 175)
  doc.text('This certificate is digitally generated and verifiable via the asset QR code. Rudralife — Lifecycle IMS.', M, doc.internal.pageSize.getHeight() - 40)

  doc.save(`${cert?.certNo ?? bead.barcode}.pdf`)
}

function imgFormat(url: string): string {
  const m = /^data:image\/([a-z]+)/i.exec(url)
  const t = (m?.[1] ?? 'png').toUpperCase()
  return t === 'JPG' ? 'JPEG' : t
}
function addImg(doc: jsPDF, url: string | undefined, x: number, y: number, w: number, h: number) {
  if (!url) { doc.setDrawColor(210, 215, 222); doc.rect(x, y, w, h); return }
  try { doc.addImage(url, imgFormat(url), x, y, w, h) } catch { doc.rect(x, y, w, h) }
}

/**
 * RRTL card-format certificate — lays out the per-bead DATA (values + barcode + serial + the two
 * images) in the same arrangement as the client's pre-printed RRTL card. Card size & positions are
 * calibratable to the physical stock.
 */
export async function generateCertificateCard(db: Database, beadId: ID): Promise<void> {
  const bead = db.beads.find((b) => b.id === beadId)
  if (!bead) return
  const cert = db.certificates.find((c) => c.id === bead.certificateId)
  const p = cert?.params ?? {}
  const sku = db.skus.find((s) => s.id === bead.skuId)
  const productName = p.productName ?? sku?.title ?? `${bead.mukhi} Mukhi ${bead.sizeTier}`

  const W = 120, H = 72
  const doc = new jsPDF({ unit: 'mm', format: [W, H], orientation: 'landscape' })

  // ---- Top branding band: logo + RRTL + lab name ----
  doc.setFillColor(208, 230, 242); doc.rect(0, 0, W, 17, 'F')
  // simple logo mark
  doc.setFillColor(150, 40, 60); doc.circle(9, 8.5, 4.2, 'F')
  doc.setFillColor(255, 255, 255); doc.circle(9, 8.5, 1.4, 'F')
  doc.setTextColor(35, 55, 95); doc.setFont('helvetica', 'bold'); doc.setFontSize(20)
  doc.text('RRTL', 16, 11)
  doc.setFontSize(8.5)
  doc.text('RUDRAKSHA RESEARCH &', 40, 7.5)
  doc.text('TESTING LABORATORY', 40, 13.5)

  // ---- Left edge: ISO (vertical) ----
  doc.setTextColor(30, 35, 45); doc.setFont('helvetica', 'bold'); doc.setFontSize(6)
  doc.text('An ISO Certified Laboratory', 5, H - 4, { angle: 90 })

  // ---- Left column: actual photo (top) + X-ray (bottom) ----
  addImg(doc, cert?.realImageUrls?.[0], 9, 21, 19, 17)
  addImg(doc, cert?.xrayImageUrls?.[0], 9, 40, 19, 17)

  // ---- Center: field rows (label : value) ----
  const rows: [string, string][] = [
    ['Product:', productName],
    ['Authentication:', p.authentication ?? 'Elaeocarpus Ganitrus Roxb'],
    ['Origin:', p.origin ?? '—'],
    ['Shape:', p.shape ?? '—'],
    ['Weight:', p.weightGrams ? `${p.weightGrams} g` : '—'],
    ['Specification:', p.specifications || '—'],
    ['Compartments:', p.compartment || '—'],
  ]
  let y = 25
  doc.setFontSize(8)
  rows.forEach(([label, val]) => {
    doc.setFont('helvetica', 'normal'); doc.setTextColor(70, 80, 95); doc.text(label, 33, y)
    doc.setFont('helvetica', 'bold'); doc.setTextColor(20, 25, 35); doc.text(String(val), 62, y)
    y += 5.2
  })

  // ---- Barcode (horizontal) + serial number, below the fields ----
  try {
    const bc = barcodeDataUrl(bead.barcode)
    doc.addImage(bc, 'PNG', 33, y - 1, 55, 9)
  } catch { /* skip */ }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(20, 25, 35)
  doc.text(cert?.certNo ?? bead.barcode, 33, y + 13)

  // ---- Right edge: website / email (vertical) ----
  doc.setFont('helvetica', 'normal'); doc.setFontSize(6); doc.setTextColor(40, 55, 80)
  doc.text('Web site: www.rrtl.in · Email: info@rrtl.in', W - 4, H - 4, { angle: 90 })

  // ---- Authorized signatory (bottom-right) ----
  doc.setFont('helvetica', 'bold'); doc.setFontSize(6); doc.setTextColor(60, 70, 85)
  doc.text('Authorized Signatory', W - 14, H - 3, { align: 'right' })

  doc.save(`${cert?.certNo ?? bead.barcode}-card.pdf`)
}
