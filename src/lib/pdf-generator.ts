import jsPDF from "jspdf"
import autoTable from "jspdf-autotable"
import { SACMS_WORDMARK_BLACK_PNG_BASE64 } from "./brand-assets"

// public/assets/img/header-footer-black-email.png is 271x96px
const WORDMARK_ASPECT = 271 / 96

export interface InvoiceData {
  orderId: string
  amount: number
  status: string // 'paid' | 'success' | 'settlement' | 'pending' | 'draft' | 'cancel' | 'cancelled' | 'expire' | 'expired' | 'failed'
  date: string
  customerName?: string
  customerEmail?: string
  /** The real catalog name (WorkspacePlan/Addon/AiCreditPack.name from
   *  /admin/pricing) — rendered bold as the item's primary line, e.g.
   *  "SaCMS Cloud Pro", "Storage +5 GB / Tahun", "AI Booster". */
  planName?: string
  /** Optional supporting context, rendered smaller directly under
   *  `planName` — e.g. "Workspace Tshirt Papua". Ignored (folded into the
   *  primary line instead) when `planName` isn't set. */
  description?: string
  paymentMethod?: string
  /** Set false for pass-through/non-VAT orders (e.g. domain registrar or one-off template) so the PDF does not back-calculate 11% PPN. Defaults to true. */
  includeVat?: boolean
}

export function sanitizePdfFilenameSegment(raw: string, fallback = "doc"): string {
  const cleaned = String(raw || "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 80)
  return cleaned || fallback
}

// ─── Colour palette ────────────────────────────────────────────────────────
const C = {
  navy:   [10,  17,  40 ] as [number,number,number],
  blue:   [37,  99,  235] as [number,number,number],
  slate:  [71,  85,  105] as [number,number,number],
  dark:   [15,  23,  42 ] as [number,number,number],
  light:  [248, 250, 252] as [number,number,number],
  border: [226, 232, 240] as [number,number,number],
  white:  [255, 255, 255] as [number,number,number],
  green:  [21,  128, 61 ] as [number,number,number],
  amber:  [180, 120, 10 ] as [number,number,number],
  red:    [185, 28,  28 ] as [number,number,number],
}

function rgb(doc: jsPDF, c: [number,number,number], type: 'fill'|'text'|'draw' = 'text') {
  if (type === 'fill') doc.setFillColor(c[0], c[1], c[2])
  if (type === 'draw') doc.setDrawColor(c[0], c[1], c[2])
  if (type === 'text') doc.setTextColor(c[0], c[1], c[2])
}

export function generateInvoicePDF(data: InvoiceData) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })

  // ─── Layout constants ──────────────────────────────────────────────────
  const W   = 210   // page width (A4)
  const H   = 297   // page height (A4)
  const ML  = 15    // margin left   (content start)
  const MR  = 195   // margin right  (content end — border reference)
  const TR  = 190   // text right    (right-aligned text anchor, 5mm inset from MR)

  // ─── Calculations ──────────────────────────────────────────────────────
  const total    = data.amount
  const includeVat = data.includeVat !== false
  const subtotal = includeVat ? Math.round(total / 1.11) : total
  const ppn      = includeVat ? total - subtotal : 0
  const fmt      = (n: number) => `Rp ${n.toLocaleString('id-ID')}`   // non-breaking space

  const st = (data.status || '').toLowerCase()
  const isPaid = st === 'success' || st === 'settlement' || st === 'paid'
  const isPending = st === 'pending' || st === 'draft' || st === 'unpaid'
  const isCancelled = st === 'cancel' || st === 'cancelled' || st === 'expire' || st === 'expired' || st === 'deny' || st === 'failed'

  const statusLabel = isPaid
    ? 'LUNAS (PAID)'
    : isPending
    ? 'MENUNGGU (PENDING)'
    : 'DIBATALKAN (CANCEL)'

  const statusColor = isPaid ? C.green : isPending ? C.amber : C.red

  // Grayscale structure throughout — this document is meant to be printed
  // on a home/office printer without burning color toner, so every
  // structural element (table, totals, footer) is a black rule or border
  // on white, never a filled colour band. The two deliberate spots of
  // colour are the real SaCMS logo mark in the header and the payment
  // status (word + total amount) — both small, not fills, cheap on any
  // printer, and both are information a glance at colour genuinely helps
  // with (brand recognition, payment state).
  const BLACK: [number, number, number] = [0, 0, 0]

  /* ═══════════════════════════════════════════════════════════════════════
     1. HEADER — plain, no filled band
  ═══════════════════════════════════════════════════════════════════════ */
  const wordmarkH = 10
  doc.addImage(SACMS_WORDMARK_BLACK_PNG_BASE64, 'PNG', ML, 9, wordmarkH * WORDMARK_ASPECT, wordmarkH)

  rgb(doc, BLACK, 'text')
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  rgb(doc, C.slate, 'text')
  doc.text('Enterprise Headless CMS  ·  billing@sacms.cloud  ·  sacms.cloud', ML, 27)

  rgb(doc, BLACK, 'text')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(24)
  doc.text('INVOICE', TR, 20, { align: 'right' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  rgb(doc, C.slate, 'text')
  doc.text(`No. ${data.orderId}`, TR, 27, { align: 'right' })

  // Double rule under the header — classic formal-document separator,
  // zero ink cost beyond two thin black lines.
  rgb(doc, BLACK, 'draw')
  doc.setLineWidth(0.6)
  doc.line(ML, 33, MR, 33)
  doc.setLineWidth(0.2)
  doc.line(ML, 35.2, MR, 35.2)

  /* ═══════════════════════════════════════════════════════════════════════
     2. META BOXES — bordered only, no fill
  ═══════════════════════════════════════════════════════════════════════ */
  const cardY  = 45
  const cardH  = 36
  const gap    = 6
  const totalW = MR - ML               // 180mm
  const card1W = totalW * 0.58         // ~104mm
  const card2W = totalW - card1W - gap // ~70mm

  rgb(doc, C.border, 'draw')
  doc.setLineWidth(0.3)
  doc.rect(ML,                cardY, card1W, cardH)
  doc.rect(ML + card1W + gap, cardY, card2W, cardH)

  // Box 1 — Billed To
  const c1xi = ML + 6
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  rgb(doc, C.slate, 'text')
  doc.text('TAGIHAN KEPADA', c1xi, cardY + 9)

  rgb(doc, BLACK, 'text')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text(data.customerName || 'Customer', c1xi, cardY + 18)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  rgb(doc, C.slate, 'text')
  doc.text(data.customerEmail || '-', c1xi, cardY + 26)

  // Box 2 — Invoice Details
  const c2xi  = ML + card1W + gap + 6         // text-left inside box 2
  const c2xr  = ML + card1W + gap + card2W - 6 // text-right inside box 2 (6mm inset)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  rgb(doc, C.slate, 'text')
  doc.text('DETAIL INVOICE', c2xi, cardY + 9)

  const metaRows: [string, string, boolean][] = [
    ['Tanggal',    data.date,   false],
    ['Metode',     data.paymentMethod || 'Midtrans Gateway', false],
    ['Status',     statusLabel, true ],
  ]
  metaRows.forEach(([label, val, isStatus], i) => {
    const ry = cardY + 16 + i * 7.5
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    rgb(doc, C.slate, 'text')
    doc.text(label, c2xi, ry)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    // Status is the one line allowed a colour — every other value stays
    // plain black, same as the rest of the document.
    rgb(doc, isStatus ? statusColor : BLACK, 'text')
    doc.text(val, c2xr, ry, { align: 'right' })
  })

  /* ═══════════════════════════════════════════════════════════════════════
     3. ITEMS TABLE — ruled lines, no filled header band
  ═══════════════════════════════════════════════════════════════════════ */
  const tableY = cardY + cardH + 10
  // `planName` is the real catalog name (WorkspacePlan/Addon/AiCreditPack —
  // whatever an admin set at /admin/pricing, e.g. "SaCMS Cloud Pro",
  // "Storage +5 GB / Tahun", "AI Booster") — the bold, primary line a
  // customer actually recognizes. `description` is optional supporting
  // context (e.g. "Workspace Tshirt Papua") shown smaller underneath, never
  // concatenated into one long truncating sentence.
  const itemName = data.planName || data.description || 'Layanan SaCMS Cloud'
  const itemSubline = data.planName && data.description ? data.description : undefined

  autoTable(doc, {
    startY: tableY,
    head: [['#', 'Nama Layanan', 'Qty', 'Harga Satuan', 'Jumlah']],
    body: [
      [
        '01',
        '', // rendered manually in didDrawCell below (two-tone name + subline)
        '1',
        fmt(subtotal),
        fmt(subtotal),
      ],
    ],
    theme: 'plain',
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: BLACK,
      fontStyle: 'bold',
      fontSize: 9,
      cellPadding: { top: 5, bottom: 5, left: 4, right: 4 },
      overflow: 'visible',
      lineColor: BLACK,
      lineWidth: { bottom: 0.5 },
    },
    bodyStyles: {
      fontSize: 9,
      textColor: BLACK,
      cellPadding: { top: 6, bottom: 6, left: 4, right: 4 },
      lineColor: C.border,
      lineWidth: 0.2,
      overflow: 'visible',
    },
    columnStyles: {
      0: { cellWidth: 16, halign: 'center' },
      1: { cellWidth: 78, overflow: 'ellipsize', minCellHeight: itemSubline ? 16 : 10 },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 36, halign: 'right' },
      4: { cellWidth: 32, halign: 'right', fontStyle: 'bold' },
    },
    didDrawCell: (hookData) => {
      if (hookData.section !== 'body' || hookData.column.index !== 1) return
      const { x, y, width, height } = hookData.cell
      const padX = 4
      const maxWidth = width - padX * 2
      rgb(doc, BLACK, 'text')
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9.5)
      const nameY = itemSubline ? y + height / 2 - 1.5 : y + height / 2 + 1.5
      doc.text(itemName, x + padX, nameY, { maxWidth })
      if (itemSubline) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(7.5)
        rgb(doc, C.slate, 'text')
        doc.text(itemSubline, x + padX, nameY + 5, { maxWidth })
      }
    },
    margin: { left: ML, right: W - MR },
  })

  /* ═══════════════════════════════════════════════════════════════════════
     4. TOTALS BLOCK — bordered box, no filled stripe
  ═══════════════════════════════════════════════════════════════════════ */
  const finalY = (doc as any).lastAutoTable?.finalY ?? tableY + 30
  const totBlockW = 85
  const totLX     = MR - totBlockW        // label x
  const totVX     = TR                    // value x (5mm inset from MR)

  let ty = finalY + 12

  const drawSummaryRow = (label: string, value: string) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    rgb(doc, C.slate, 'text')
    doc.text(label, totLX, ty)
    rgb(doc, BLACK, 'text')
    doc.text(value, totVX, ty, { align: 'right' })
    ty += 7
  }

  if (includeVat) {
    drawSummaryRow('Subtotal (DPP)', fmt(subtotal))
    drawSummaryRow('PPN 11%',        fmt(ppn))
  } else {
    drawSummaryRow('Subtotal', fmt(subtotal))
  }

  // Grand total — bordered box instead of a filled colour stripe; the
  // amount itself carries the one status colour (matches the badge above),
  // the label stays plain black.
  rgb(doc, BLACK, 'draw')
  doc.setLineWidth(0.5)
  doc.rect(totLX - 5, ty, totBlockW + 5, 13)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  rgb(doc, BLACK, 'text')
  doc.text('TOTAL PEMBAYARAN', totLX, ty + 8)
  rgb(doc, statusColor, 'text')
  doc.text(fmt(total), totVX, ty + 8, { align: 'right' })
  ty += 19

  /* ═══════════════════════════════════════════════════════════════════════
     5. NOTES — left column, sits beside totals
  ═══════════════════════════════════════════════════════════════════════ */
  const noteY = finalY + 12
  rgb(doc, BLACK, 'text')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.text('Catatan:', ML, noteY)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  rgb(doc, C.slate, 'text')
  const notes = [
    '• Pembayaran diproses secara otomatis melalui gerbang Midtrans.',
    '• Simpan dokumen invoice ini sebagai bukti transaksi resmi.',
    '• Butuh bantuan atau e-Faktur? Hubungi: billing@sacms.cloud',
  ]
  notes.forEach((n, i) => doc.text(n, ML, noteY + 8 + i * 7))

  /* ═══════════════════════════════════════════════════════════════════════
     6. WATERMARK (PAID / DRAFT / CANCEL) — faint grey, not colour
  ═══════════════════════════════════════════════════════════════════════ */
  doc.saveGraphicsState()
  doc.setGState(new (doc as any).GState({ opacity: 0.07 }))
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(60)
  doc.setTextColor(60, 60, 60)
  if (isPaid) {
    doc.text('LUNAS', W / 2, H / 2, { align: 'center', angle: -35 })
  } else if (isCancelled) {
    doc.text('DIBATALKAN', W / 2, H / 2, { align: 'center', angle: -35 })
  } else {
    doc.text('DRAFT / MENUNGGU', W / 2, H / 2, { align: 'center', angle: -35 })
  }
  doc.restoreGraphicsState()

  /* ═══════════════════════════════════════════════════════════════════════
     7. FOOTER — plain, thin top rule instead of a filled bar
  ═══════════════════════════════════════════════════════════════════════ */
  rgb(doc, BLACK, 'draw')
  doc.setLineWidth(0.4)
  doc.line(ML, H - 20, MR, H - 20)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  rgb(doc, C.slate, 'text')
  doc.text(
    'Dokumen ini dibuat secara otomatis oleh sistem SaCMS. Tidak memerlukan tanda tangan.',
    W / 2, H - 13, { align: 'center' }
  )
  doc.text(`© ${new Date().getFullYear()} SaCMS | www.sacms.cloud`, W / 2, H - 7, { align: 'center' })

  doc.setFontSize(7.5)
  doc.text('Halaman 1 / 1', TR, H - 7, { align: 'right' })

  /* ═══════════════════════════════════════════════════════════════════════
     8. SAVE
  ═══════════════════════════════════════════════════════════════════════ */
  doc.save(`Invoice_${sanitizePdfFilenameSegment(data.orderId, 'order')}.pdf`)
  return doc
}
