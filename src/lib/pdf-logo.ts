import type jsPDF from "jspdf"
import { SACMS_WORDMARK_BLACK_PNG_BASE64 } from "./brand-assets"

/** header-footer-black-email.png is 271x96px. */
const WORDMARK_ASPECT = 271 / 96

/** Draws the SaCMS logo with "Smart CMS" under the wordmark. Returns its width in mm. */
export function drawPdfLogo(doc: jsPDF, x: number, y: number, height: number): number {
  const width = height * WORDMARK_ASPECT
  doc.addImage(SACMS_WORDMARK_BLACK_PNG_BASE64, "PNG", x, y, width, height)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(height * 0.95)
  doc.setTextColor(90)
  doc.text("Smart CMS", x + width * 0.29, y + height)
  doc.setTextColor(0)
  return width
}
