import JSZip from "jszip"
import PizZip from "pizzip"
import Docxtemplater from "docxtemplater"
import { extractDocxPlaceholdersFromBuffer, type ExtractedPlaceholder } from "@/lib/docx-template-parser"

// Mirrors MAX_ATTACHMENT_CHARS already used for plain-text attachments in
// schema-step.tsx — keeps every attachment kind within the same AI prompt
// budget regardless of source format.
const MAX_EXTRACTED_CHARS = 20_000

// Hard ZIP-bomb guard limits for both DOCX and XLSX OOXML archives.
const MAX_ZIP_ENTRIES = 200
const MAX_ZIP_SINGLE_ENTRY_BYTES = 10 * 1024 * 1024
const MAX_ZIP_UNCOMPRESSED_BYTES = 25 * 1024 * 1024
const MAX_ZIP_COMPRESSION_RATIO = 100
const MIN_RATIO_CHECK_BYTES = 2 * 1024 * 1024

const MAX_SHEETS = 5
const MAX_SAMPLE_ROWS = 10
const MAX_COLS = 100
const MAX_SHARED_STRINGS = 100_000

export interface ParsedSheet {
  name: string
  headers: string[]
  rows: string[][]
}

export interface DocumentAnalysisResult {
  fullText: string
  truncated: boolean
  placeholders?: ExtractedPlaceholder[]
  sheets?: ParsedSheet[]
}

function capText(text: string): { fullText: string; truncated: boolean } {
  const truncated = text.length > MAX_EXTRACTED_CHARS
  return { fullText: text.slice(0, MAX_EXTRACTED_CHARS), truncated }
}

function isZipSignature(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b
}

async function readZipEntryBounded(
  entry: JSZip.JSZipObject,
  maxEntryBytes: number,
  budget: { remaining: number },
): Promise<Buffer> {
  const limit = Math.min(maxEntryBytes, budget.remaining)
  if (limit <= 0) {
    throw new Error("Ukuran konten arsip melebihi batas aman (potensi ZIP bomb).")
  }
  return await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    let received = 0
    let settled = false
    const stream = entry.nodeStream("nodebuffer")
    stream.on("data", (chunk: Buffer) => {
      if (settled) return
      received += chunk.length
      if (received > limit) {
        settled = true
        stream.pause()
        const destroyable = stream as unknown as { destroy?: () => void }
        if (typeof destroyable.destroy === "function") {
          destroyable.destroy()
        }
        reject(new Error("Ukuran konten arsip melebihi batas aman (potensi ZIP bomb)."))
        return
      }
      chunks.push(chunk)
    })
    stream.on("error", (err: Error) => {
      if (settled) return
      settled = true
      reject(err)
    })
    stream.on("end", () => {
      if (settled) return
      settled = true
      budget.remaining -= received
      resolve(Buffer.concat(chunks, received))
    })
  })
}

async function loadSafeZipArchive(
  buffer: Buffer,
  options: { verifyActualXmlSizes?: boolean } = {},
): Promise<JSZip> {
  if (!isZipSignature(buffer)) {
    throw new Error("Berkas bukan arsip OOXML ZIP yang valid.")
  }

  const zip = await JSZip.loadAsync(buffer)
  const entries = Object.values(zip.files)
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new Error("Arsip dokumen memiliki terlalu banyak file internal (potensi ZIP bomb).")
  }

  let declaredTotal = 0
  for (const entry of entries) {
    if (entry.name.includes("\0") || entry.name.split("/").some((seg) => seg === "..")) {
      throw new Error("Arsip dokumen mengandung path internal yang tidak aman.")
    }
    const declaredSize = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize
    if (typeof declaredSize === "number" && Number.isFinite(declaredSize) && declaredSize > 0) {
      if (declaredSize > MAX_ZIP_SINGLE_ENTRY_BYTES) {
        throw new Error("Salah satu file internal dokumen melebihi batas ukuran aman (potensi ZIP bomb).")
      }
      declaredTotal += declaredSize
      if (declaredTotal > MAX_ZIP_UNCOMPRESSED_BYTES) {
        throw new Error("Total ukuran arsip dokumen saat diekstrak melebihi batas aman (potensi ZIP bomb).")
      }
    }
  }

  if (
    declaredTotal > MIN_RATIO_CHECK_BYTES &&
    buffer.length > 0 &&
    declaredTotal / buffer.length > MAX_ZIP_COMPRESSION_RATIO
  ) {
    throw new Error("Rasio kompresi arsip dokumen tidak wajar (potensi ZIP bomb).")
  }

  // Central directory headers can be spoofed; when handing the raw buffer to
  // synchronous decompressors (PizZip/Docxtemplater), stream-verify actual
  // inflated bytes for XML entries first so bombs abort immediately.
  if (options.verifyActualXmlSizes) {
    const budget = { remaining: MAX_ZIP_UNCOMPRESSED_BYTES }
    let actualTotal = 0
    for (const entry of entries) {
      if (entry.dir) continue
      const lower = entry.name.toLowerCase()
      if (lower.endsWith(".xml") || lower.endsWith(".rels")) {
        const inflated = await readZipEntryBounded(entry, MAX_ZIP_SINGLE_ENTRY_BYTES, budget)
        actualTotal += inflated.length
        if (
          actualTotal > MIN_RATIO_CHECK_BYTES &&
          buffer.length > 0 &&
          actualTotal / buffer.length > MAX_ZIP_COMPRESSION_RATIO
        ) {
          throw new Error("Rasio kompresi aktual arsip dokumen tidak wajar (potensi ZIP bomb).")
        }
      }
    }
  }

  return zip
}

function findZipEntry(zip: JSZip, targetPath: string): JSZip.JSZipObject | null {
  const normalized = targetPath.replace(/^\/+/, "")
  const exact = zip.file(normalized)
  if (exact) return exact
  const lowerTarget = normalized.toLowerCase()
  for (const name of Object.keys(zip.files)) {
    if (name.toLowerCase() === lowerTarget) {
      return zip.files[name] ?? null
    }
  }
  return null
}

function decodeXmlEntities(input: string): string {
  if (!input.includes("&")) return input
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_m, entity: string) => {
    switch (entity) {
      case "amp":
        return "&"
      case "lt":
        return "<"
      case "gt":
        return ">"
      case "quot":
        return '"'
      case "apos":
        return "'"
      default: {
        const codePoint = entity.startsWith("#x")
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10)
        if (!Number.isFinite(codePoint) || codePoint <= 0 || codePoint > 0x10ffff) return ""
        try {
          return String.fromCodePoint(codePoint)
        } catch {
          return ""
        }
      }
    }
  })
}

function parseXmlAttributes(tagSource: string): Map<string, string> {
  const attrs = new Map<string, string>()
  const re = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let match: RegExpExecArray | null
  while ((match = re.exec(tagSource)) !== null) {
    const key = match[1]
    const rawVal = match[2] !== undefined ? match[2] : (match[3] ?? "")
    attrs.set(key, decodeXmlEntities(rawVal))
  }
  return attrs
}

function extractTextRuns(xmlFragment: string): string {
  // Strip phonetic ruby annotations (<rPh>...</rPh>) so CJK ruby hints don't pollute cell text.
  const withoutRuby = xmlFragment.replace(/<(?:[A-Za-z0-9_]+:)?rPh\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?rPh>/g, "")
  const parts: string[] = []
  const re = /<(?:[A-Za-z0-9_]+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?t>/g
  let match: RegExpExecArray | null
  while ((match = re.exec(withoutRuby)) !== null) {
    parts.push(decodeXmlEntities(match[1]))
  }
  return parts.join("")
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = []
  const openTagRe = /<(?:[A-Za-z0-9_]+:)?si(?:\s[^>]*)?>/g
  let match: RegExpExecArray | null
  while (strings.length < MAX_SHARED_STRINGS && (match = openTagRe.exec(xml)) !== null) {
    const start = match.index + match[0].length
    const closeIdx = xml.indexOf("</", start)
    let end = -1
    let searchFrom = closeIdx
    while (searchFrom !== -1) {
      const gt = xml.indexOf(">", searchFrom)
      if (gt === -1) break
      const closing = xml.slice(searchFrom + 2, gt).trim()
      if (closing === "si" || closing.endsWith(":si")) {
        end = searchFrom
        openTagRe.lastIndex = gt + 1
        break
      }
      searchFrom = xml.indexOf("</", gt + 1)
    }
    if (end === -1) break
    strings.push(extractTextRuns(xml.slice(start, end)))
  }
  return strings
}

function resolveWorkbookTarget(target: string): string | null {
  const clean = target.trim().replace(/\\/g, "/")
  if (!clean || clean.includes("\0")) return null
  const combined = clean.startsWith("/") ? clean.slice(1) : `xl/${clean}`
  const segments = combined.split("/")
  const normalized: string[] = []
  for (const seg of segments) {
    if (!seg || seg === ".") continue
    if (seg === "..") {
      if (normalized.length === 0) return null
      normalized.pop()
      continue
    }
    normalized.push(seg)
  }
  return normalized.join("/")
}

function colLettersToIndex(ref: string): number {
  let idx = 0
  let len = 0
  for (let i = 0; i < ref.length; i++) {
    const code = ref.charCodeAt(i)
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64)
      len++
    } else if (code >= 97 && code <= 122) {
      idx = idx * 26 + (code - 96)
      len++
    } else {
      break
    }
  }
  return len > 0 ? idx - 1 : -1
}

function parseWorksheetSampleRows(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = []
  const maxRows = 1 + MAX_SAMPLE_ROWS
  const rowOpenRe = /<(?:[A-Za-z0-9_]+:)?row(?:\s[^>]*)?>/g
  let rowMatch: RegExpExecArray | null

  while (rows.length < maxRows && (rowMatch = rowOpenRe.exec(xml)) !== null) {
    const openTag = rowMatch[0]
    if (openTag.endsWith("/>")) continue
    const rowStart = rowMatch.index + openTag.length
    let rowEnd = -1
    let closeSearch = xml.indexOf("</", rowStart)
    while (closeSearch !== -1) {
      const gt = xml.indexOf(">", closeSearch)
      if (gt === -1) break
      const closing = xml.slice(closeSearch + 2, gt).trim()
      if (closing === "row" || closing.endsWith(":row")) {
        rowEnd = closeSearch
        rowOpenRe.lastIndex = gt + 1
        break
      }
      closeSearch = xml.indexOf("</", gt + 1)
    }
    if (rowEnd === -1) break

    const rowXml = xml.slice(rowStart, rowEnd)
    const cells: string[] = []
    let nextCol = 0

    const cellOpenRe = /<(?:[A-Za-z0-9_]+:)?c(?:\s[^>]*)?\/?>/g
    let cellMatch: RegExpExecArray | null
    while ((cellMatch = cellOpenRe.exec(rowXml)) !== null) {
      const cellTag = cellMatch[0]
      const attrs = parseXmlAttributes(cellTag)
      const refAttr = attrs.get("r")
      const parsedCol = refAttr ? colLettersToIndex(refAttr) : -1
      const colIdx = parsedCol >= 0 ? parsedCol : nextCol
      nextCol = colIdx + 1

      if (cellTag.endsWith("/>")) continue

      const cellContentStart = cellMatch.index + cellTag.length
      let cellContentEnd = -1
      let cSearch = rowXml.indexOf("</", cellContentStart)
      while (cSearch !== -1) {
        const gt = rowXml.indexOf(">", cSearch)
        if (gt === -1) break
        const closing = rowXml.slice(cSearch + 2, gt).trim()
        if (closing === "c" || closing.endsWith(":c")) {
          cellContentEnd = cSearch
          cellOpenRe.lastIndex = gt + 1
          break
        }
        cSearch = rowXml.indexOf("</", gt + 1)
      }
      if (cellContentEnd === -1) break
      if (colIdx >= MAX_COLS) continue

      const inner = rowXml.slice(cellContentStart, cellContentEnd)
      const cellType = attrs.get("t") || ""
      let value = ""

      if (cellType === "inlineStr") {
        value = extractTextRuns(inner)
      } else {
        const vMatch = /<(?:[A-Za-z0-9_]+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?v>/.exec(inner)
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : ""
        if (cellType === "s") {
          const sIdx = Number.parseInt(rawVal, 10)
          value = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : ""
        } else if (cellType === "b") {
          value = rawVal === "1" ? "TRUE" : rawVal === "0" ? "FALSE" : rawVal
        } else {
          value = rawVal
        }
      }

      while (cells.length <= colIdx) cells.push("")
      cells[colIdx] = value
    }

    rows.push(cells)
  }

  // Pad rows to uniform width (matching sheet_to_json's defval: "" behavior)
  const maxWidth = rows.reduce((m, r) => Math.max(m, r.length), 0)
  return rows.map((r) => {
    if (r.length >= maxWidth) return r
    return [...r, ...Array<string>(maxWidth - r.length).fill("")]
  })
}

/**
 * Extracts both the readable full text AND any {placeholder} letter
 * variables from a .docx — the same detection the document_template field's
 * upload wizard already uses (docx-template-parser.ts), reused here so a
 * schema built from this analysis uses the exact same slugs the template
 * merge will later look for.
 */
export async function analyzeDocxBuffer(buffer: Buffer): Promise<DocumentAnalysisResult> {
  // Defend against ZIP bombs before synchronous PizZip/Docxtemplater inflation.
  await loadSafeZipArchive(buffer, { verifyActualXmlSizes: true })

  const placeholders = extractDocxPlaceholdersFromBuffer(buffer)

  let rawText = ""
  try {
    const zip = new PizZip(buffer)
    const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true })
    rawText = doc.getFullText()
  } catch {
    // Malformed/unparseable document — placeholders (if any were still
    // found by the more tolerant XML scan inside extractDocxPlaceholdersFromBuffer)
    // remain useful signal even without the full body text.
  }

  const { fullText, truncated } = capText(rawText)
  return { fullText, truncated, placeholders }
}

/**
 * Reads every sheet (capped) of an .xlsx OOXML workbook into a header row +
 * a handful of sample rows using bounded JSZip extraction (no vulnerable `xlsx`
 * package, no prototype pollution, and protected against ZIP bombs).
 */
export async function analyzeXlsxBuffer(buffer: Buffer): Promise<DocumentAnalysisResult> {
  if (!isZipSignature(buffer)) {
    throw new Error(
      "Format .xls lama (binary) tidak didukung demi keamanan. Simpan ulang berkas sebagai .xlsx atau .csv lalu unggah kembali.",
    )
  }

  const zip = await loadSafeZipArchive(buffer)
  const budget = { remaining: MAX_ZIP_UNCOMPRESSED_BYTES }

  const workbookEntry = findZipEntry(zip, "xl/workbook.xml")
  if (!workbookEntry) {
    throw new Error("Berkas .xlsx tidak memiliki xl/workbook.xml yang valid.")
  }
  const workbookXml = (await readZipEntryBounded(workbookEntry, MAX_ZIP_SINGLE_ENTRY_BYTES, budget)).toString("utf8")

  // Map relationship IDs -> worksheet archive paths
  const relMap = new Map<string, string>()
  const relsEntry = findZipEntry(zip, "xl/_rels/workbook.xml.rels")
  if (relsEntry) {
    const relsXml = (await readZipEntryBounded(relsEntry, MAX_ZIP_SINGLE_ENTRY_BYTES, budget)).toString("utf8")
    const relTagRe = /<(?:[A-Za-z0-9_]+:)?Relationship\b[^>]*>/g
    let relMatch: RegExpExecArray | null
    while ((relMatch = relTagRe.exec(relsXml)) !== null) {
      const attrs = parseXmlAttributes(relMatch[0])
      const id = attrs.get("Id")
      const target = attrs.get("Target")
      if (id && target) {
        const resolved = resolveWorkbookTarget(target)
        if (resolved) relMap.set(id, resolved)
      }
    }
  }

  // Collect ordered sheets from xl/workbook.xml (capped at MAX_SHEETS)
  const sheetDefs: Array<{ name: string; targetPath: string }> = []
  const sheetTagRe = /<(?:[A-Za-z0-9_]+:)?sheet\b[^>]*>/g
  let sheetMatch: RegExpExecArray | null
  while (sheetDefs.length < MAX_SHEETS && (sheetMatch = sheetTagRe.exec(workbookXml)) !== null) {
    const attrs = parseXmlAttributes(sheetMatch[0])
    const name = attrs.get("name") || `Sheet${sheetDefs.length + 1}`
    const relId = attrs.get("r:id") || attrs.get("id")
    const sheetId = attrs.get("sheetId")
    const targetPath =
      (relId ? relMap.get(relId) : undefined) ??
      (sheetId ? `xl/worksheets/sheet${sheetId}.xml` : `xl/worksheets/sheet${sheetDefs.length + 1}.xml`)
    sheetDefs.push({ name, targetPath })
  }

  // Load shared strings table if present
  let sharedStrings: string[] = []
  const sharedStringsEntry = findZipEntry(zip, "xl/sharedStrings.xml")
  if (sharedStringsEntry) {
    const sharedStringsXml = (
      await readZipEntryBounded(sharedStringsEntry, MAX_ZIP_SINGLE_ENTRY_BYTES, budget)
    ).toString("utf8")
    sharedStrings = parseSharedStringsXml(sharedStringsXml)
  }

  const sheets: ParsedSheet[] = []
  const textParts: string[] = []

  for (const def of sheetDefs) {
    const sheetEntry = findZipEntry(zip, def.targetPath)
    if (!sheetEntry) continue
    const sheetXml = (await readZipEntryBounded(sheetEntry, MAX_ZIP_SINGLE_ENTRY_BYTES, budget)).toString("utf8")
    const rows = parseWorksheetSampleRows(sheetXml, sharedStrings)
    const headers = (rows[0] || []).map((h) => h.trim())
    const sampleRows = rows.slice(1, 1 + MAX_SAMPLE_ROWS)
    sheets.push({ name: def.name, headers, rows: sampleRows })

    textParts.push(`Sheet "${def.name}" — kolom: ${headers.join(", ") || "(tidak terdeteksi)"}`)
    for (const row of sampleRows) textParts.push(row.join(" | "))
  }

  const { fullText, truncated } = capText(textParts.join("\n"))
  return { fullText, truncated, sheets }
}

/** Plain text extraction from a PDF — no OCR, so a scanned/image-only PDF yields empty text. */
export async function analyzePdfBuffer(buffer: Buffer): Promise<DocumentAnalysisResult> {
  const { default: pdfParse } = await import("pdf-parse")
  const data = await pdfParse(buffer)
  const { fullText, truncated } = capText(data.text || "")
  return { fullText, truncated }
}
