import jsPDF from "jspdf"
import { SACMS_WORDMARK_BLACK_PNG_BASE64 } from "./brand-assets"
import type { CompanyProfile } from "./proposal-document"

export const LEFT = 25
export const RIGHT = 190
export const WIDTH = RIGHT - LEFT
export const BOTTOM = 272
export const LINE = 5
const WORDMARK_ASPECT = 271 / 96

/** A4 page with the plain type, margins and letterhead used for formal documents. */
export class FormalPdf {
  readonly doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })
  y = 22

  font(style: "normal" | "bold" = "normal", size = 10.5) {
    this.doc.setFont("helvetica", style)
    this.doc.setFontSize(size)
    this.doc.setTextColor(0)
  }

  lines(value: string, width: number): string[] {
    return this.doc.splitTextToSize(value, width) as string[]
  }

  ensure(needed: number) {
    if (this.y + needed <= BOTTOM) return
    this.newPage()
  }

  newPage() {
    this.doc.addPage()
    this.y = 22
  }

  text(value: string, x = LEFT, width = RIGHT - x) {
    for (const line of this.lines(value, width)) {
      this.ensure(LINE)
      this.doc.text(line, x, this.y)
      this.y += LINE
    }
  }

  heading(value: string, align: "left" | "center" = "left") {
    this.y += 3
    this.ensure(LINE * 3)
    this.font("bold")
    this.doc.text(value, align === "center" ? (LEFT + RIGHT) / 2 : LEFT, this.y, { align })
    this.y += LINE + 1
    this.font()
  }

  labelled(label: string, value: string, labelWidth: number) {
    this.ensure(LINE)
    this.doc.text(label, LEFT, this.y)
    this.doc.text(":", LEFT + labelWidth, this.y)
    this.text(value, LEFT + labelWidth + 3)
  }

  /** "a. ..." or "1. ..." with a hanging indent, kept on one page. */
  listItem(marker: string, value: string) {
    this.ensure(this.lines(value, WIDTH - 6).length * LINE)
    this.doc.text(marker, LEFT, this.y)
    this.text(value, LEFT + 6)
    this.y += 1
  }

  letterhead(company: CompanyProfile) {
    const { doc } = this
    const logoHeight = 11
    doc.addImage(SACMS_WORDMARK_BLACK_PNG_BASE64, "PNG", LEFT, 13, logoHeight * WORDMARK_ASPECT, logoHeight)
    const headX = LEFT + logoHeight * WORDMARK_ASPECT + 8
    this.font("bold", 13)
    doc.text(company.legalName || "(nama perusahaan belum diisi)", headX, 17)
    this.font("normal", 8.5)
    const headLines = [
      ...this.lines(company.address || "(alamat belum diisi)", RIGHT - headX),
      [company.phone && `Telepon ${company.phone}`, company.email, company.website].filter(Boolean).join(" | "),
    ].filter(Boolean)
    headLines.forEach((line, i) => doc.text(line, headX, 21.5 + i * 4))
    this.y = Math.max(27, 21.5 + headLines.length * 4)
    doc.setDrawColor(0)
    doc.setLineWidth(0.8)
    doc.line(LEFT, this.y, RIGHT, this.y)
    doc.setLineWidth(0.2)
    doc.line(LEFT, this.y + 1.2, RIGHT, this.y + 1.2)
    this.y += 11
    this.font()
  }

  /** Title and "Halaman x dari y" on every page, plus a mark on drafts. */
  finish(title: string, draftMark: string | null) {
    const { doc } = this
    const pageCount = doc.getNumberOfPages()
    for (let page = 1; page <= pageCount; page++) {
      doc.setPage(page)
      if (draftMark) {
        this.font("bold", 9)
        doc.text(draftMark, RIGHT, 9, { align: "right" })
      }
      this.font("normal", 8)
      doc.text(title, LEFT, 286)
      doc.text(`Halaman ${page} dari ${pageCount}`, RIGHT, 286, { align: "right" })
    }
    return doc
  }
}
