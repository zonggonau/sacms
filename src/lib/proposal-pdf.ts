import jsPDF from "jspdf"
import autoTable from "jspdf-autotable"
import { SACMS_WORDMARK_BLACK_PNG_BASE64 } from "./brand-assets"
import { sanitizePdfFilenameSegment } from "./pdf-generator"
import { rupiah, type ProposalLetter } from "./proposal-document"

const LEFT = 25
const RIGHT = 190
const WIDTH = RIGHT - LEFT
const BOTTOM = 272
const LINE = 5
const WORDMARK_ASPECT = 271 / 96

/**
 * Draws the offer as an Indonesian business letter: letterhead, number,
 * attachment, subject, addressee, body, signature, followed by an attachment
 * with the scope, prices and terms. `demoQrDataUrl` must be rendered first
 * because jsPDF needs it synchronously.
 */
export function renderProposalPdf(letter: ProposalLetter, demoQrDataUrl?: string): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })
  const { company } = letter
  let y = 0

  const font = (style: "normal" | "bold" = "normal", size = 10.5) => {
    doc.setFont("helvetica", style)
    doc.setFontSize(size)
    doc.setTextColor(0)
  }
  const ensure = (needed: number) => {
    if (y + needed <= BOTTOM) return
    doc.addPage()
    y = 22
  }
  const text = (value: string, x = LEFT, width = RIGHT - x) => {
    for (const line of doc.splitTextToSize(value, width) as string[]) {
      ensure(LINE)
      doc.text(line, x, y)
      y += LINE
    }
  }
  const heading = (value: string) => {
    y += 3
    ensure(LINE * 3)
    font("bold")
    doc.text(value, LEFT, y)
    y += LINE + 1
    font()
  }
  const labelled = (label: string, value: string, labelWidth: number) => {
    ensure(LINE)
    doc.text(label, LEFT, y)
    doc.text(":", LEFT + labelWidth, y)
    text(value, LEFT + labelWidth + 3)
  }

  // Letterhead
  const logoHeight = 11
  doc.addImage(SACMS_WORDMARK_BLACK_PNG_BASE64, "PNG", LEFT, 13, logoHeight * WORDMARK_ASPECT, logoHeight)
  const headX = LEFT + logoHeight * WORDMARK_ASPECT + 8
  font("bold", 13)
  doc.text(company.legalName || "(nama perusahaan belum diisi)", headX, 17)
  font("normal", 8.5)
  const headLines = [
    ...(doc.splitTextToSize(company.address || "(alamat belum diisi)", RIGHT - headX) as string[]),
    [company.phone && `Telepon ${company.phone}`, company.email, company.website].filter(Boolean).join(" | "),
  ].filter(Boolean)
  headLines.forEach((line, i) => doc.text(line, headX, 21.5 + i * 4))
  y = Math.max(27, 21.5 + headLines.length * 4)
  doc.setDrawColor(0)
  doc.setLineWidth(0.8)
  doc.line(LEFT, y, RIGHT, y)
  doc.setLineWidth(0.2)
  doc.line(LEFT, y + 1.2, RIGHT, y + 1.2)
  y += 11

  // Date, number, attachment, subject
  font()
  doc.text(letter.placeAndDate, RIGHT, y, { align: "right" })
  y += LINE + 1
  labelled("Nomor", letter.number, 22)
  labelled("Lampiran", "1 (satu) berkas", 22)
  labelled("Perihal", letter.subject, 22)
  y += 5

  letter.recipient.forEach((line) => text(line, LEFT, 110))
  y += 5
  text("Dengan hormat,")
  y += 2
  letter.paragraphs.forEach((paragraph) => {
    text(paragraph)
    y += 2.5
  })
  text(letter.closing)
  y += 6

  // Signature
  ensure(48)
  const signX = 120
  text("Hormat kami,", signX)
  font("bold")
  text(company.legalName || "(nama perusahaan belum diisi)", signX)
  y += 22
  text(company.signerName || "(penanda tangan belum diisi)", signX)
  font()
  if (company.signerTitle) text(company.signerTitle, signX)

  // Attachment
  doc.addPage()
  y = 22
  font("bold", 12)
  text("LAMPIRAN SURAT PENAWARAN")
  font()
  labelled("Nomor", letter.number, 22)
  labelled("Perihal", letter.subject, 22)
  doc.line(LEFT, y - 1, RIGHT, y - 1)
  y += 4

  heading("1. Rincian pekerjaan dan harga")
  autoTable(doc, {
    startY: y - 2,
    margin: { left: LEFT, right: 210 - RIGHT, top: 22, bottom: 297 - BOTTOM },
    head: [["No.", "Uraian", "Volume", "Harga satuan", "Jumlah"]],
    body: letter.items.length
      ? letter.items.map((item, i) => [
          String(i + 1),
          item.description ? `${item.name}\n${item.description}` : item.name,
          `${item.quantity.toLocaleString("id-ID")} ${item.unit}`,
          rupiah(item.unitPriceIdr),
          rupiah(item.quantity * item.unitPriceIdr),
        ])
      : [["", "(rincian belum diisi)", "", "", ""]],
    foot: [[{ content: "Total", colSpan: 4, styles: { halign: "right" } }, rupiah(letter.total)]],
    showFoot: "lastPage",
    rowPageBreak: "avoid",
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, textColor: 0, lineColor: 120, lineWidth: 0.2, cellPadding: 2 },
    headStyles: { fillColor: 235, textColor: 0, fontStyle: "bold" },
    footStyles: { fillColor: 255, textColor: 0, fontStyle: "bold", halign: "right" },
    columnStyles: {
      0: { cellWidth: 10, halign: "center" },
      2: { cellWidth: 24 },
      3: { cellWidth: 32, halign: "right" },
      4: { cellWidth: 34, halign: "right" },
    },
  })
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6
  font()
  if (letter.total > 0) text(`Terbilang: ${letter.totalInWords}.`)

  let section = 2
  if (letter.pages.length > 0) {
    heading(`${section++}. Halaman website`)
    text(`${letter.pages.join(", ")}.`)
  }
  if (letter.terms.length > 0) {
    heading(`${section++}. Pelaksanaan dan pembayaran`)
    letter.terms.forEach((term) => {
      labelled(term.label, term.value, 38)
      y += 1
    })
  }
  heading(`${section++}. Ketentuan`)
  letter.conditions.forEach((condition, i) => {
    ensure((doc.splitTextToSize(condition, WIDTH - 6) as string[]).length * LINE)
    doc.text(`${String.fromCharCode(97 + i)}.`, LEFT, y)
    text(condition, LEFT + 6)
    y += 1
  })

  if (letter.demoUrl) {
    heading(`${section++}. Contoh tampilan`)
    ensure(32)
    const top = y
    if (demoQrDataUrl) doc.addImage(demoQrDataUrl, "PNG", LEFT, top - 3, 26, 26)
    const demoX = demoQrDataUrl ? LEFT + 32 : LEFT
    text("Contoh website untuk klien ini dapat dilihat pada alamat berikut:", demoX)
    text(letter.demoUrl, demoX)
    if (demoQrDataUrl) y = Math.max(y, top + 28)
  }

  if (company.npwp || company.nib) {
    heading(`${section++}. Identitas penyedia`)
    labelled("Nama", company.legalName, 38)
    if (company.nib) labelled("NIB", company.nib, 38)
    if (company.npwp) labelled("NPWP", company.npwp, 38)
  }

  if (letter.hasApprovalBlock) {
    y += 3
    ensure(50)
    font("bold")
    text("Persetujuan klien")
    font()
    text(`${letter.institutionName} menyetujui rincian pekerjaan, harga, dan ketentuan dalam surat penawaran ini.`)
    y += 3
    text("Tempat, tanggal: ..............................................")
    y += 22
    text("..............................................")
    text(letter.isIndividual ? "Nama dan tanda tangan" : "Nama, jabatan, dan tanda tangan")
  }

  const pageCount = doc.getNumberOfPages()
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page)
    if (letter.isDraft) {
      font("bold", 9)
      doc.text("KONSEP, BELUM BERLAKU SEBAGAI PENAWARAN RESMI", RIGHT, 9, { align: "right" })
    }
    font("normal", 8)
    doc.text(`Surat Penawaran ${letter.number}`, LEFT, 286)
    doc.text(`Halaman ${page} dari ${pageCount}`, RIGHT, 286, { align: "right" })
  }
  return doc
}

export function downloadProposalPdf(letter: ProposalLetter, demoQrDataUrl?: string) {
  const name = sanitizePdfFilenameSegment(letter.institutionName, "klien")
  const number = letter.isDraft ? "KONSEP" : sanitizePdfFilenameSegment(letter.number, "surat")
  renderProposalPdf(letter, demoQrDataUrl).save(`Surat_Penawaran_${number}_${name}.pdf`)
}
