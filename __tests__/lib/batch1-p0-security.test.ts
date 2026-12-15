import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import JSZip from "jszip"

vi.mock("server-only", () => ({}))

const mockDnsLookup = vi.fn()
vi.mock("dns/promises", () => ({
  default: { lookup: (...args: unknown[]) => mockDnsLookup(...args) },
  lookup: (...args: unknown[]) => mockDnsLookup(...args),
}))

import {
  getDeploymentStatus,
  addDomainToProject,
  removeDomainFromProject,
  deleteVercelProject,
} from "@/lib/vercel-client"
import { isPlatformHost, resolveTrustedOriginSync } from "@/lib/trusted-host"
import { assertSafeExternalPostgresUrl } from "@/lib/byo-infra-validation"
import { isSafeCanonicalRelativePath } from "@/lib/validations/website-template"
import { starterLockViolations, type StarterLock } from "@/lib/infrastructure/starter-template"
import { analyzeXlsxBuffer, analyzeDocxBuffer } from "@/lib/document-analysis"
import {
  redactPasswordFields,
  hashPasswordFieldsRecursive,
  type ComponentFieldMap,
} from "@/lib/content/password-redaction"
import { validateMagicBytes } from "@/lib/validations/media"
import { parseWebsiteTemplateEnvVars } from "@/lib/infrastructure/frontend-env"

describe("Batch 1 P0 Security Hardening — pure & boundary guards", () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv }
  })

  afterEach(() => {
    process.env = { ...originalEnv }
    vi.unstubAllGlobals()
  })

  describe("P0-2: vercel-client path traversal & query injection guard", () => {
    it("rejects traversal and query injection in deploymentId, projectId, and domain before calling fetch", async () => {
      process.env.VERCEL_ACCESS_TOKEN = "test-token"
      const fetchSpy = vi.fn()
      vi.stubGlobal("fetch", fetchSpy)

      await expect(getDeploymentStatus("../projects/victim")).rejects.toThrow(/Invalid Vercel/i)
      await expect(getDeploymentStatus("dpl_123?teamId=evil")).rejects.toThrow(/Invalid Vercel/i)
      await expect(deleteVercelProject("../../teams/victim")).rejects.toThrow(/Invalid Vercel/i)
      await expect(addDomainToProject("prj_ok123", "evil.com/../../env")).rejects.toThrow(/Invalid domain/i)
      await expect(removeDomainFromProject("prj_ok123", "evil.com?x=1")).rejects.toThrow(/Invalid domain/i)

      expect(fetchSpy).not.toHaveBeenCalled()
    })
  })

  describe("P0-4: frontend-env blocks {{SACMS_API_KEY}} in NEXT_PUBLIC_*", () => {
    it("drops or rejects NEXT_PUBLIC_* entries referencing {{SACMS_API_KEY}}", () => {
      const parsed = parseWebsiteTemplateEnvVars([
        {
          path: ".env.example",
          content: [
            "NEXT_PUBLIC_SACMS_API_KEY={{SACMS_API_KEY}}",
            "SACMS_API_KEY={{SACMS_API_KEY}}",
            "NEXT_PUBLIC_BRAND=SaCMS Demo",
          ].join("\n"),
        },
      ])

      expect(parsed.find((v) => v.key === "NEXT_PUBLIC_SACMS_API_KEY")).toBeUndefined()
      expect(parsed.find((v) => v.key === "NEXT_PUBLIC_BRAND")).toEqual({
        key: "NEXT_PUBLIC_BRAND",
        literalValue: "SaCMS Demo",
      })
    })
  })

  describe("P0-6: trusted-host strict RFC host validation & production HTTPS", () => {
    it("rejects smuggled hosts with path/userinfo/whitespace tricks", () => {
      expect(isPlatformHost("evil.com/.sacms.cloud")).toBe(false)
      expect(isPlatformHost("sacms.cloud:@evil.com")).toBe(false)
      expect(isPlatformHost("evil.com?a=.sacms.cloud")).toBe(false)
      expect(isPlatformHost("evil.com#.sacms.cloud")).toBe(false)
      expect(isPlatformHost("sacms.cloud:99999")).toBe(false)
      expect(isPlatformHost("sacms.cloud:abc")).toBe(false)
    })

    it("takes the right-most x-forwarded-host hop and forces https in production", () => {
      ;(process.env as Record<string, string | undefined>).NODE_ENV = "production"
      process.env.NEXT_PUBLIC_ROOT_DOMAIN = "sacms.cloud"
      process.env.NEXT_PUBLIC_APP_URL = "https://sacms.cloud"

      const origin = resolveTrustedOriginSync({
        headers: new Headers({
          "x-forwarded-host": "evil.attacker.test, app.sacms.cloud",
          "x-forwarded-proto": "http",
        }),
      })
      expect(origin).toBe("https://app.sacms.cloud")

      const smuggled = resolveTrustedOriginSync({
        headers: new Headers({
          "x-forwarded-host": "app.sacms.cloud, evil.attacker.test",
          "x-forwarded-proto": "https",
        }),
      })
      expect(smuggled).toBe("https://sacms.cloud")
    })
  })

  describe("P0-8: byo-infra-validation blocks libpq query-param SSRF & internal DB host", () => {
    it("rejects libpq override parameters, fragments, and multi-host URLs", async () => {
      mockDnsLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }])

      await expect(
        assertSafeExternalPostgresUrl("postgresql://user:pass@db.example.com:5432/app?host=127.0.0.1"),
      ).rejects.toThrow(/parameter|query|tidak diizinkan/i)

      await expect(
        assertSafeExternalPostgresUrl("postgresql://user:pass@db.example.com:5432/app?hostaddr=169.254.169.254"),
      ).rejects.toThrow(/parameter|query|tidak diizinkan/i)

      await expect(
        assertSafeExternalPostgresUrl("postgresql://user:pass@db.example.com:5432/app?passfile=/etc/passwd"),
      ).rejects.toThrow(/parameter|query|tidak diizinkan/i)

      await expect(
        assertSafeExternalPostgresUrl("postgresql://user:pass@db.example.com:5432/app?options=-c+log_statement=all"),
      ).rejects.toThrow(/parameter|query|tidak diizinkan/i)

      await expect(
        assertSafeExternalPostgresUrl("postgresql://user:pass@db.example.com:5432/app#frag"),
      ).rejects.toThrow(/fragment|tidak valid/i)

      await expect(
        assertSafeExternalPostgresUrl("postgresql://user:pass@db.example.com:5432,127.0.0.1:5432/app"),
      ).rejects.toThrow()
    })

    it("blocks connecting to the platform master DB host+port even with a different database name", async () => {
      process.env.DATABASE_URL = "postgresql://master:secret@master-pg.internal.example:5432/sacms_prod"
      mockDnsLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }])

      await expect(
        assertSafeExternalPostgresUrl("postgresql://tenant:pw@alias-to-master.example:5432/other_db?sslmode=require"),
      ).rejects.toThrow(/internal|platform|master/i)
    })

    it("accepts clean external Postgres URL with allowed query parameters", async () => {
      process.env.DATABASE_URL = "postgresql://master:secret@127.0.0.1:5432/sacms_prod"
      mockDnsLookup.mockImplementation(async (host: string) => {
        if (host === "127.0.0.1") return [{ address: "127.0.0.1", family: 4 }]
        return [{ address: "93.184.216.34", family: 4 }]
      })

      const parsed = await assertSafeExternalPostgresUrl(
        "postgresql://user:pass@db.example.com:5432/tenant_db?sslmode=require&connect_timeout=10",
      )
      expect(parsed.hostname).toBe("db.example.com")
    })
  })

  describe("P0-9: canonical relative bundle paths & starter lock alias bypass", () => {
    it("enforces strict canonical POSIX relative paths while allowing benign double-dot filenames", () => {
      expect(isSafeCanonicalRelativePath("src/app/page.tsx")).toBe(true)
      expect(isSafeCanonicalRelativePath("app/..weird-file.ts")).toBe(true)
      expect(isSafeCanonicalRelativePath(".env.example")).toBe(true)

      expect(isSafeCanonicalRelativePath("./src/app/page.tsx")).toBe(false)
      expect(isSafeCanonicalRelativePath("/etc/passwd")).toBe(false)
      expect(isSafeCanonicalRelativePath("src/app/")).toBe(false)
      expect(isSafeCanonicalRelativePath("src//app/page.tsx")).toBe(false)
      expect(isSafeCanonicalRelativePath("src\\app\\page.tsx")).toBe(false)
      expect(isSafeCanonicalRelativePath("C:src/page.tsx")).toBe(false)
      expect(isSafeCanonicalRelativePath("src/../package.json")).toBe(false)
      expect(isSafeCanonicalRelativePath("src/a\0b.ts")).toBe(false)
    })

    it("detects starter lock bypass attempts via ./ or a/../ canonical aliases", () => {
      const lock: StarterLock = {
        repo: "zonggonau/sacms-starter-template-site",
        commit: "abc123",
        files: {
          "lib/sacms.ts": "sha256-expected",
        },
      }

      const violations = starterLockViolations(lock, [
        { path: "./lib/sacms.ts", content: "export const hacked = true" },
      ])
      expect(violations.length).toBeGreaterThan(0)
      expect(violations[0]).toContain("lib/sacms.ts")

      const aliasViolations = starterLockViolations(lock, [
        { path: "foo/../lib/sacms.ts", content: "export const hacked = true" },
      ])
      expect(aliasViolations.length).toBeGreaterThan(0)
    })
  })

  describe("P0-10: bounded JSZip OOXML .xlsx parser & ZIP-bomb guard (no xlsx pkg)", () => {
    async function buildSampleXlsx(): Promise<Buffer> {
      const zip = new JSZip()
      zip.file(
        "xl/workbook.xml",
        `<?xml version="1.0" encoding="UTF-8"?>
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheets>
            <sheet name="Produk" sheetId="1" r:id="rId1"/>
          </sheets>
        </workbook>`,
      )
      zip.file(
        "xl/_rels/workbook.xml.rels",
        `<?xml version="1.0" encoding="UTF-8"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
        </Relationships>`,
      )
      zip.file(
        "xl/sharedStrings.xml",
        `<?xml version="1.0" encoding="UTF-8"?>
        <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">
          <si><t>Nama &amp; Judul</t></si>
          <si><t>Harga</t></si>
          <si><t>Aktif</t></si>
          <si><t>Kopi Arabika</t></si>
        </sst>`,
      )
      zip.file(
        "xl/worksheets/sheet1.xml",
        `<?xml version="1.0" encoding="UTF-8"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData>
            <row r="1">
              <c r="A1" t="s"><v>0</v></c>
              <c r="B1" t="s"><v>1</v></c>
              <c r="C1" t="s"><v>2</v></c>
              <c r="D1" t="inlineStr"><is><t>Catatan</t></is></c>
            </row>
            <row r="2">
              <c r="A2" t="s"><v>3</v></c>
              <c r="B2"><v>45000</v></c>
              <c r="C2" t="b"><v>1</v></c>
              <c r="D2" t="inlineStr"><is><t>Asli &lt;Papua&gt;</t></is></c>
            </row>
          </sheetData>
        </worksheet>`,
      )
      return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }))
    }

    it("parses .xlsx shared strings, numbers, booleans, inlineStr, and XML entities cleanly", async () => {
      const buf = await buildSampleXlsx()
      const res = await analyzeXlsxBuffer(buf)
      expect(res.sheets).toHaveLength(1)
      expect(res.sheets![0]).toEqual({
        name: "Produk",
        headers: ["Nama & Judul", "Harga", "Aktif", "Catatan"],
        rows: [["Kopi Arabika", "45000", "TRUE", "Asli <Papua>"]],
      })
      expect(res.fullText).toContain('Sheet "Produk"')
      expect(res.fullText).toContain("Kopi Arabika | 45000 | TRUE | Asli <Papua>")
    })

    it("rejects legacy binary OLE2 .xls files with a clear security message", async () => {
      const fakeOle2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
      await expect(analyzeXlsxBuffer(fakeOle2)).rejects.toThrow(/\.xls/i)
    })

    it("rejects ZIP bombs with excessive entry count or high compression ratio on both XLSX and DOCX", async () => {
      const manyEntriesZip = new JSZip()
      for (let i = 0; i < 205; i++) {
        manyEntriesZip.file(`f${i}.txt`, "x")
      }
      const manyBuf = Buffer.from(await manyEntriesZip.generateAsync({ type: "nodebuffer" }))
      await expect(analyzeXlsxBuffer(manyBuf)).rejects.toThrow(/ZIP bomb/i)
      await expect(analyzeDocxBuffer(manyBuf)).rejects.toThrow(/ZIP bomb/i)

      const bombZip = new JSZip()
      // 3 MB of zeroes compresses to ~3 KB (>100x compression ratio & >2 MB threshold)
      bombZip.file("word/document.xml", "A".repeat(3 * 1024 * 1024))
      const bombBuf = Buffer.from(
        await bombZip.generateAsync({
          type: "nodebuffer",
          compression: "DEFLATE",
          compressionOptions: { level: 9 },
        }),
      )
      await expect(analyzeDocxBuffer(bombBuf)).rejects.toThrow(/ZIP bomb/i)
      await expect(analyzeXlsxBuffer(bombBuf)).rejects.toThrow(/ZIP bomb/i)
    })
  })

  describe("P0-11: recursive password hashing & redaction inside components and repeaters", () => {
    it("hashes and redacts passwords inside component, repeater (componentSlug & __component), and rejects fake $2b$ prefixes", async () => {
      const componentMap: ComponentFieldMap = new Map([
        [
          "cred-block",
          [
            { slug: "label", type: "text" },
            { slug: "secret", type: "password" },
          ],
        ],
      ])
      const schemaFields = [
        { slug: "top_secret", type: "password" },
        { slug: "single_comp", type: "component", options: { componentSlug: "cred-block" } },
        { slug: "rep_items", type: "repeater", options: { componentSlug: "cred-block" } },
        { slug: "blocks", type: "dynamicZone" },
      ]

      const raw = {
        // Malicious fake bcrypt prefix (not 60 chars) must still be hashed!
        top_secret: "$2b$10$not-a-real-bcrypt-hash",
        single_comp: { label: "Primary", secret: "plain-1" },
        rep_items: [{ label: "Row 1", secret: "plain-2" }],
        blocks: [{ __component: "cred-block", label: "Zone 1", secret: "plain-3" }],
      }

      const hashed = await hashPasswordFieldsRecursive(raw, null, schemaFields, componentMap)
      // Fake short "$2b$10$..." prefix must NOT bypass bcrypt.hash
      expect(hashed.top_secret).not.toBe("$2b$10$not-a-real-bcrypt-hash")
      expect(String(hashed.top_secret)).toMatch(/^\$2[aby]\$12\$/)
      expect(String((hashed.single_comp as Record<string, unknown>).secret)).not.toBe("plain-1")
      expect(String((hashed.single_comp as Record<string, unknown>).secret)).toMatch(/^\$2[aby]\$12\$/)
      expect(String((hashed.rep_items as Record<string, unknown>[])[0].secret)).not.toBe("plain-2")
      expect(String((hashed.blocks as Record<string, unknown>[])[0].secret)).not.toBe("plain-3")

      const redacted = redactPasswordFields(hashed, schemaFields, componentMap)
      expect(redacted).not.toHaveProperty("top_secret")
      expect(redacted.single_comp).toEqual({ label: "Primary" })
      expect(redacted.rep_items).toEqual([{ label: "Row 1" }])
      expect(redacted.blocks).toEqual([{ __component: "cred-block", label: "Zone 1" }])
    })
  })

  describe("SVG validation hardening (OOM fix & XSS/SSRF bypass prevention)", () => {
    it("rejects xml-stylesheet PIs, external CSS url(), and quoted-> href bypasses", () => {
      const xmlStylesheetSvg = Buffer.from(
        `<?xml version="1.0"?><?xml-stylesheet type="text/xsl" href="https://evil.test/xss.xsl"?><svg xmlns="http://www.w3.org/2000/svg"></svg>`,
      )
      expect(validateMagicBytes(xmlStylesheetSvg, "image/svg+xml")).toBe(false)

      const quotedGtHrefSvg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg"><image data-x=">" href="https://evil.test/exfil.png"/></svg>`,
      )
      expect(validateMagicBytes(quotedGtHrefSvg, "image/svg+xml")).toBe(false)

      const externalCssUrlSvg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg"><style>rect { fill: url(https://evil.test/track.svg#a); }</style><rect/></svg>`,
      )
      expect(validateMagicBytes(externalCssUrlSvg, "image/svg+xml")).toBe(false)

      const safeSvg = Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0%"/></linearGradient></defs><rect fill="url(#g)" width="24" height="24"/></svg>`,
      )
      expect(validateMagicBytes(safeSvg, "image/svg+xml")).toBe(true)
    })
  })
})
