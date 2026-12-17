import PizZip from "pizzip"
import Docxtemplater from "docxtemplater"

export interface ExtractedPlaceholder {
  raw: string
  key: string
  name: string
  inferredType: string
  isRelationField?: boolean
  relationTarget?: string
}

/**
 * Infer the best field type based on the placeholder name using token boundaries
 * so short keywords (e.g. "wa", "isi", "no", "rp") don't falsely match inside
 * unrelated words like "nama_siswa", "jadwal", "posisi", "ekonomi", or "korporasi".
 */
export function inferFieldType(variableName: string): string {
  const normalized = variableName
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
  const tokens = normalized.split(/[^a-z0-9]+/).filter(Boolean)
  const tokenSet = new Set(tokens)

  const hasExact = (...words: string[]) => words.some((w) => tokenSet.has(w))
  const hasWordOrCompound = (...words: string[]) =>
    words.some((w) => tokens.some((t) => t === w || (w.length >= 4 && t.includes(w))))

  if (hasExact("isi", "body") || hasWordOrCompound("alamat", "keterangan", "deskripsi", "catatan")) {
    return "textarea"
  }
  if (hasExact("hp", "wa", "telp", "phone") || hasWordOrCompound("telepon", "whatsapp", "handphone", "phone", "telp")) {
    return "phone"
  }
  if (hasWordOrCompound("email", "surel")) {
    return "email"
  }
  if (hasExact("rp") || hasWordOrCompound("gaji", "harga", "biaya", "nominal", "tarif", "amount")) {
    return "currency"
  }
  if (
    hasExact("nip", "nik", "no", "nomor", "umur", "tahun", "jumlah", "kuota", "angka") ||
    hasWordOrCompound("nomor", "jumlah", "kuota", "angka")
  ) {
    return "number"
  }
  if (hasExact("tgl", "date", "lahir", "waktu") || hasWordOrCompound("tanggal", "lahir", "waktu")) {
    return "date"
  }
  if (
    hasExact("foto", "file", "logo", "ttd", "paraf", "image") ||
    hasWordOrCompound("foto", "gambar", "image", "logo", "lampiran", "paraf")
  ) {
    return "media"
  }

  return "text"
}

/**
 * Generate human-readable label from slug
 * Example: 'nama_pejabat' -> 'Nama Pejabat', 'nomor_surat' -> 'Nomor Surat'
 */
export function generateReadableName(slug: string): string {
  if (!slug) return ""
  return slug
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ")
}

/**
 * Extract all {placeholder} and {nested.placeholder} variables from a DOCX binary / ArrayBuffer
 */
export function extractDocxPlaceholdersFromBuffer(buffer: ArrayBuffer | Uint8Array | string): ExtractedPlaceholder[] {
  try {
    const zip = new PizZip(buffer)
    const placeholderSet = new Set<string>()
    const tagRegex = /\{([^{}]+)\}/g

    // Method 1: Use Docxtemplater getFullText() for consolidated text stream
    try {
      const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true })
      const fullText = doc.getFullText()
      let match: RegExpExecArray | null
      while ((match = tagRegex.exec(fullText)) !== null) {
        const rawTag = match[1].trim()
        const cleanTag = rawTag.replace(/^([#\/\^>@%]\s*)/, "").trim()
        if (cleanTag && !cleanTag.includes("<") && !cleanTag.includes(">") && !cleanTag.startsWith("w:")) {
          placeholderSet.add(cleanTag)
        }
      }
    } catch (e) {
      // Fallback to XML scanning
    }

    // Method 2: Comprehensive XML scanner across document, headers, footers, footnotes, tables
    const xmlFiles = Object.keys(zip.files).filter(
      name => name.startsWith("word/") && (name.endsWith(".xml") || name.endsWith(".xml.rels"))
    )

    for (const fileName of xmlFiles) {
      const file = zip.file(fileName)
      if (!file) continue

      const content = file.asText()
      // Strip XML elements while preserving text
      const strippedXml = content.replace(/<[^>]+>/g, "")

      let match: RegExpExecArray | null
      const localRegex = /\{([^{}]+)\}/g
      while ((match = localRegex.exec(strippedXml)) !== null) {
        const rawTag = match[1].trim()
        const cleanTag = rawTag.replace(/^([#\/\^>@%]\s*)/, "").trim()

        if (!cleanTag || cleanTag.startsWith("w:") || cleanTag.includes("<") || cleanTag.includes(">")) {
          continue
        }

        placeholderSet.add(cleanTag)
      }
    }

    const results: ExtractedPlaceholder[] = []

    for (const key of Array.from(placeholderSet)) {
      const slug = key.toLowerCase().replace(/[^a-z0-9_.]/g, "_")
      const readable = generateReadableName(key)
      const inferred = inferFieldType(key)

      results.push({
        raw: `{${key}}`,
        key: slug,
        name: readable,
        inferredType: inferred,
      })
    }

    return results
  } catch (error) {
    console.error("[EXTRACT_DOCX_ERROR]:", error)
    return []
  }
}
