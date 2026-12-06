import { describe, it, expect } from "vitest"
import { buildSafeCsv, escapeCsvCell } from "@/lib/csv-client"

describe("csv-client", () => {
  it("neutralizes spreadsheet formula prefixes in string cells", () => {
    expect(escapeCsvCell('=HYPERLINK("http://evil.test","click")')).toBe(
      `"'=HYPERLINK(""http://evil.test"",""click"")"`
    )
    expect(escapeCsvCell("+1+1")).toBe(`"'+1+1"`)
    expect(escapeCsvCell("-cmd|' /C calc'!A0")).toBe(`"'-cmd|' /C calc'!A0"`)
    expect(escapeCsvCell("@SUM(A1:A2)")).toBe(`"'@SUM(A1:A2)"`)
    expect(escapeCsvCell("  =1+1")).toBe(`"'  =1+1"`)
    expect(escapeCsvCell("\t=1+1")).toBe(`"'\t=1+1"`)
  })

  it("preserves negative numbers and normal text while escaping quotes", () => {
    expect(escapeCsvCell(-5000)).toBe(`"-5000"`)
    expect(escapeCsvCell(125000)).toBe(`"125000"`)
    expect(escapeCsvCell('Acme "Pro" #1 & 100%')).toBe(`"Acme ""Pro"" #1 & 100%"`)
    expect(escapeCsvCell(null)).toBe(`""`)
    expect(escapeCsvCell(undefined)).toBe(`""`)
  })

  it("prepends UTF-8 BOM and uses CRLF line endings", () => {
    const csv = buildSafeCsv(["Tenant", "Amount"], [["=EVIL()", 1000]])
    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toBe('\uFEFF"Tenant","Amount"\r\n"\'=EVIL()","1000"\r\n')
  })
})
