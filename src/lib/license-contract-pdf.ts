import type jsPDF from "jspdf"
import autoTable from "jspdf-autotable"
import { BOTTOM, FormalPdf, LEFT, LINE, RIGHT, WIDTH } from "./formal-pdf"
import type { LicenseContractDocument } from "./license-contract"
import { sanitizePdfFilenameSegment } from "./pdf-generator"

const CENTER = (LEFT + RIGHT) / 2

/** Draws the license agreement: parties, articles, signatures and quota appendix. */
export function renderLicenseContractPdf(contract: LicenseContractDocument): jsPDF {
  const pdf = new FormalPdf()
  const { doc } = pdf
  const centered = (value: string, size: number, style: "normal" | "bold" = "bold") => {
    pdf.font(style, size)
    for (const line of pdf.lines(value, WIDTH)) {
      doc.text(line, CENTER, pdf.y, { align: "center" })
      pdf.y += LINE + 1
    }
    pdf.font()
  }

  pdf.letterhead(contract.company)
  centered("PERJANJIAN LISENSI PENGGUNAAN PERANGKAT LUNAK", 13)
  centered(`Nomor: ${contract.number}`, 10.5, "normal")
  pdf.y += 4

  pdf.text(contract.opening)
  pdf.y += 2
  for (const party of contract.parties) {
    pdf.heading(party.heading)
    party.rows.forEach(([label, value]) => pdf.labelled(label, value, 34))
    pdf.text(party.closing)
  }
  pdf.y += 3
  pdf.text(
    "PIHAK PERTAMA dan PIHAK KEDUA selanjutnya disebut PARA PIHAK, sepakat mengadakan Perjanjian Lisensi Penggunaan Perangkat Lunak (Perjanjian) dengan ketentuan sebagai berikut.",
  )

  contract.articles.forEach((article, i) => {
    pdf.y += 2
    pdf.ensure(LINE * 5)
    centered(`Pasal ${i + 1}`, 10.5)
    centered(article.title, 10.5)
    article.clauses.forEach((clause, n) =>
      article.clauses.length === 1 ? pdf.text(clause) : pdf.listItem(`${n + 1}.`, clause),
    )
  })

  // Keep the closing sentence with the signatures.
  pdf.y += 4
  pdf.ensure(70)
  pdf.text(contract.closing)
  pdf.y += 6
  const top = pdf.y
  contract.signatures.forEach((side, i) => {
    const x = i === 0 ? LEFT : CENTER + 5
    const width = WIDTH / 2 - 5
    pdf.y = top
    pdf.font("bold")
    pdf.text(side.role, x, width)
    pdf.font()
    if (side.organization) pdf.text(side.organization, x, width)
    pdf.y = top + 38
    pdf.font("bold")
    pdf.text(side.name, x, width)
    pdf.font()
    if (side.title) pdf.text(side.title, x, width)
  })

  pdf.newPage()
  centered("LAMPIRAN", 12)
  centered("Kuota Layanan dan Masa Berlaku", 10.5)
  centered(`Perjanjian Nomor: ${contract.number}`, 10.5, "normal")
  autoTable(doc, {
    startY: pdf.y + 2,
    margin: { left: LEFT, right: 210 - RIGHT, top: 22, bottom: 297 - BOTTOM },
    body: contract.appendix,
    theme: "grid",
    styles: { font: "helvetica", fontSize: 10, textColor: 0, lineColor: 120, lineWidth: 0.2, cellPadding: 2.5 },
    columnStyles: { 0: { cellWidth: 50, fontStyle: "bold" } },
  })

  return pdf.finish(
    `Perjanjian Lisensi ${contract.number}`,
    contract.isDraft ? "KONSEP, BELUM BERLAKU SEBAGAI PERJANJIAN" : null,
  )
}

export function downloadLicenseContractPdf(contract: LicenseContractDocument) {
  const name = sanitizePdfFilenameSegment(contract.licensee, "pelanggan")
  const number = contract.isDraft ? "KONSEP" : sanitizePdfFilenameSegment(contract.number, "nomor")
  renderLicenseContractPdf(contract).save(`Perjanjian_Lisensi_${number}_${name}.pdf`)
}
