import type jsPDF from "jspdf"
import autoTable from "jspdf-autotable"
import { BOTTOM, FormalPdf, LEFT, LINE, RIGHT } from "./formal-pdf"
import { sanitizePdfFilenameSegment } from "./pdf-generator"
import { rupiah, type ProposalLetter } from "./proposal-document"

/**
 * Draws the offer as an Indonesian business letter: letterhead, number,
 * attachment, subject, addressee, body, signature, followed by an attachment
 * with the scope, prices and terms. `demoQrDataUrl` must be rendered first
 * because jsPDF needs it synchronously.
 */
export function renderProposalPdf(letter: ProposalLetter, demoQrDataUrl?: string): jsPDF {
  const pdf = new FormalPdf()
  const { doc } = pdf
  const { company } = letter
  pdf.letterhead(company)

  // Date, number, attachment, subject
  doc.text(letter.placeAndDate, RIGHT, pdf.y, { align: "right" })
  pdf.y += LINE + 1
  pdf.labelled("Nomor", letter.number, 22)
  pdf.labelled("Lampiran", "1 (satu) berkas", 22)
  pdf.labelled("Perihal", letter.subject, 22)
  pdf.y += 5

  letter.recipient.forEach((line) => pdf.text(line, LEFT, 110))
  pdf.y += 5
  pdf.text("Dengan hormat,")
  pdf.y += 2
  letter.paragraphs.forEach((paragraph) => {
    pdf.text(paragraph)
    pdf.y += 2.5
  })
  pdf.text(letter.closing)
  pdf.y += 6

  // Signature
  pdf.ensure(48)
  const signX = 120
  pdf.text("Hormat kami,", signX)
  pdf.font("bold")
  pdf.text(company.legalName || "(nama perusahaan belum diisi)", signX)
  pdf.y += 22
  pdf.text(company.signerName || "(penanda tangan belum diisi)", signX)
  pdf.font()
  if (company.signerTitle) pdf.text(company.signerTitle, signX)

  // Attachment
  pdf.newPage()
  pdf.font("bold", 12)
  pdf.text("LAMPIRAN SURAT PENAWARAN")
  pdf.font()
  pdf.labelled("Nomor", letter.number, 22)
  pdf.labelled("Perihal", letter.subject, 22)
  doc.line(LEFT, pdf.y - 1, RIGHT, pdf.y - 1)
  pdf.y += 4

  pdf.heading("1. Rincian pekerjaan dan harga")
  autoTable(doc, {
    startY: pdf.y - 2,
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
  pdf.y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6
  pdf.font()
  if (letter.total > 0) pdf.text(`Terbilang: ${letter.totalInWords}.`)

  let section = 2
  if (letter.pages.length > 0) {
    pdf.heading(`${section++}. Halaman website`)
    pdf.text(`${letter.pages.join(", ")}.`)
  }
  if (letter.terms.length > 0) {
    pdf.heading(`${section++}. Pelaksanaan dan pembayaran`)
    letter.terms.forEach((term) => {
      pdf.labelled(term.label, term.value, 38)
      pdf.y += 1
    })
  }
  pdf.heading(`${section++}. Ketentuan`)
  letter.conditions.forEach((condition, i) => pdf.listItem(`${String.fromCharCode(97 + i)}.`, condition))

  if (letter.demoUrl) {
    pdf.heading(`${section++}. Contoh tampilan`)
    pdf.ensure(32)
    const top = pdf.y
    if (demoQrDataUrl) doc.addImage(demoQrDataUrl, "PNG", LEFT, top - 3, 26, 26)
    const demoX = demoQrDataUrl ? LEFT + 32 : LEFT
    pdf.text("Contoh website untuk klien ini dapat dilihat pada alamat berikut:", demoX)
    pdf.text(letter.demoUrl, demoX)
    if (demoQrDataUrl) pdf.y = Math.max(pdf.y, top + 28)
  }

  if (company.npwp || company.nib) {
    pdf.heading(`${section++}. Identitas penyedia`)
    pdf.labelled("Nama", company.legalName, 38)
    if (company.nib) pdf.labelled("NIB", company.nib, 38)
    if (company.npwp) pdf.labelled("NPWP", company.npwp, 38)
  }

  if (letter.hasApprovalBlock) {
    pdf.y += 3
    pdf.ensure(50)
    pdf.font("bold")
    pdf.text("Persetujuan klien")
    pdf.font()
    pdf.text(`${letter.institutionName} menyetujui rincian pekerjaan, harga, dan ketentuan dalam surat penawaran ini.`)
    pdf.y += 3
    pdf.text("Tempat, tanggal: ..............................................")
    pdf.y += 22
    pdf.text("..............................................")
    pdf.text(letter.isIndividual ? "Nama dan tanda tangan" : "Nama, jabatan, dan tanda tangan")
  }

  return pdf.finish(
    `Surat Penawaran ${letter.number}`,
    letter.isDraft ? "KONSEP, BELUM BERLAKU SEBAGAI PENAWARAN RESMI" : null,
  )
}

export function downloadProposalPdf(letter: ProposalLetter, demoQrDataUrl?: string) {
  const name = sanitizePdfFilenameSegment(letter.institutionName, "klien")
  const number = letter.isDraft ? "KONSEP" : sanitizePdfFilenameSegment(letter.number, "surat")
  renderProposalPdf(letter, demoQrDataUrl).save(`Surat_Penawaran_${number}_${name}.pdf`)
}
