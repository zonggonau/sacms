/**
 * Client-side CSV builder & downloader with spreadsheet formula-injection
 * neutralization (OWASP CSV Injection) and UTF-8 BOM for Excel compatibility.
 */

export type CsvCellValue = string | number | boolean | null | undefined

const FORMULA_PREFIX_RE = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/

export function escapeCsvCell(value: CsvCellValue): string {
  const raw = value === null || value === undefined ? "" : String(value)
  const neutralized = typeof value === "string" && FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw
  return `"${neutralized.replaceAll('"', '""')}"`
}

export function buildSafeCsv(headers: CsvCellValue[], rows: CsvCellValue[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ]
  return `\uFEFF${lines.join("\r\n")}\r\n`
}

export function downloadSafeCsv(filename: string, headers: CsvCellValue[], rows: CsvCellValue[][]): void {
  const csv = buildSafeCsv(headers, rows)
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement("a")
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  } finally {
    URL.revokeObjectURL(url)
  }
}
