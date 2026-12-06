import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { buildModernWorkspaceBootstrap } from "@/lib/infrastructure/workspace-bootstrap"
import { classifyStarterFileZone, starterLockFor, starterLockViolations } from "@/lib/infrastructure/starter-template"
import { fetchRemoteMediaSafely, MediaImportError } from "@/lib/infrastructure/media-url-import"
import { buildSamplePlan } from "@/lib/sample-content/plan"
import { sampleEntryData } from "@/lib/sample-content/values"
import { DESIGN_PRESETS, getDesignPreset, listDesignPresets } from "@/lib/mcp/design-presets"
import { auditWebsiteQuality } from "@/lib/infrastructure/website-quality-audit"
import { requiredScopeForTool } from "@/lib/mcp-global-scopes"
import { WORKSPACE_TOOL_SCOPES } from "@/lib/mcp/workspace/tool-scopes"
import { isToolInProfile } from "@/lib/mcp/workspace/tool-profiles"
import { WORKSPACE_MCP_VERSION, buildWorkspacePlaybook } from "@/lib/mcp/workspace-guidance"
import { GLOBAL_MCP_VERSION } from "@/lib/mcp/global-guidance"

describe("MCP v5.3 Website Quality Upgrades (Tahap 1-4)", () => {
  describe("Tahap 1: Modern Workspace Bootstrap & Zone-Based Starter Lock", () => {
    it("bootstraps a modern Next.js 16 + TypeScript + Tailwind v4 + shadcn/ui project", () => {
      const files = buildModernWorkspaceBootstrap("kopi-nusantara")
      const paths = files.map((f) => f.path)
      expect(paths).toContain("package.json")
      expect(paths).toContain("next.config.ts")
      expect(paths).toContain("tsconfig.json")
      expect(paths).toContain("components.json")
      expect(paths).toContain("src/app/globals.css")
      expect(paths).toContain("src/app/layout.tsx")
      expect(paths).toContain("src/app/page.tsx")
      expect(paths).toContain("src/app/not-found.tsx")
      expect(paths).toContain("src/components/ui/button.tsx")
      expect(paths).toContain("src/components/ui/card.tsx")
      expect(paths).toContain("src/components/ui/badge.tsx")
      expect(paths).toContain("src/lib/sacms.ts")

      const pkg = JSON.parse(files.find((f) => f.path === "package.json")!.content)
      expect(pkg.dependencies["lucide-react"]).toBeDefined()
      expect(pkg.dependencies["tailwind-merge"]).toBeDefined()
      expect(pkg.devDependencies["tailwindcss"]).toBeDefined()

      const audit = auditWebsiteQuality({ files, siteSettingsPopulated: true })
      expect(audit.blockers).toEqual([])
      expect(audit.passed).toBe(true)
      expect(["A", "B"]).toContain(audit.grade)
    })

    it("locks only core SaCMS bridge files while keeping UI, theme, and package.json editable", () => {
      expect(classifyStarterFileZone("src/lib/sacms/client.ts")).toBe("locked")
      expect(classifyStarterFileZone("src/lib/sanitize.ts")).toBe("locked")
      expect(classifyStarterFileZone("src/app/api/revalidate/route.ts")).toBe("locked")
      expect(classifyStarterFileZone("tsconfig.json")).toBe("locked")

      expect(classifyStarterFileZone("package.json")).toBe("mergeable")
      expect(classifyStarterFileZone("next.config.ts")).toBe("mergeable")
      expect(classifyStarterFileZone("src/app/globals.css")).toBe("mergeable")

      expect(classifyStarterFileZone("src/app/page.tsx")).toBe("open")
      expect(classifyStarterFileZone("src/app/layout.tsx")).toBe("open")
      expect(classifyStarterFileZone("src/components/site/header.tsx")).toBe("open")

      const lock = starterLockFor({
        repo: "zonggonau/sacms-starter-template-site",
        commit: "a".repeat(40),
        files: [
          { path: "src/lib/sacms/client.ts", content: "// original client", encoding: "utf-8" },
          { path: "src/app/page.tsx", content: "// original page", encoding: "utf-8" },
          { path: "src/app/globals.css", content: "/* original css */", encoding: "utf-8" },
        ],
        schema: { groups: [], contentTypes: [], singleTypes: [], components: [] },
      })
      // Editing open & mergeable files produces zero violations
      expect(
        starterLockViolations(lock, [
          { path: "src/lib/sacms/client.ts", content: "// original client" },
          { path: "src/app/page.tsx", content: "// bespoke custom page" },
          { path: "src/app/globals.css", content: "/* custom OKLCH theme */" },
        ]),
      ).toEqual([])

      // Editing a locked bridge file is blocked
      const breaches = starterLockViolations(lock, [
        { path: "src/lib/sacms/client.ts", content: "// tampered client" },
      ])
      expect(breaches).toHaveLength(1)
      expect(breaches[0]).toContain("src/lib/sacms/client.ts")
    })
  })

  describe("Tahap 2: SSRF-Safe Media URL Importer & Media-Aware Sample Seeding", () => {
    it("blocks private/localhost URLs via SSRF guard", async () => {
      await expect(
        fetchRemoteMediaSafely("https://127.0.0.1/secret.png"),
      ).rejects.toMatchObject({ code: "SSRF_BLOCKED" })

      await expect(
        fetchRemoteMediaSafely("http://images.unsplash.com/photo.jpg"),
      ).rejects.toMatchObject({ code: "SSRF_BLOCKED" })
    })

    it("rejects SVG/HTML payloads even from public HTTPS endpoints", async () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
      await expect(
        fetchRemoteMediaSafely("https://cdn.example.com/icon.svg", {
          assertUrlImpl: async (u) => new URL(u),
          fetchImpl: async () =>
            new Response(svg, { status: 200, headers: { "content-type": "image/svg+xml" } }),
        }),
      ).rejects.toBeInstanceOf(MediaImportError)
    })

    it("downloads a valid raster PNG and optimizes it to WebP", async () => {
      const pngBuffer = await sharp({
        create: { width: 120, height: 80, channels: 3, background: { r: 30, g: 58, b: 95 } },
      })
        .png()
        .toBuffer()

      const result = await fetchRemoteMediaSafely("https://images.unsplash.com/photo-123", {
        filename: "hero-banner.png",
        optimizeWebp: true,
        assertUrlImpl: async (u) => new URL(u),
        fetchImpl: async () =>
          new Response(new Uint8Array(pngBuffer), {
            status: 200,
            headers: { "content-type": "image/png" },
          }),
      })

      expect(result.mimeType).toBe("image/webp")
      expect(result.filename).toBe("hero-banner.webp")
      expect(result.width).toBe(120)
      expect(result.height).toBe(80)
      expect(result.buffer.length).toBeGreaterThan(0)
    })

    it("marks media/mediaMultiple fillable and rotates mediaIds when provided to sample planner/generator", () => {
      const schema = {
        contentTypes: [
          {
            name: "Menu",
            slug: "menu",
            fields: [
              { name: "Title", slug: "title", type: "text", required: true },
              { name: "Photo", slug: "photo", type: "media", required: true },
              { name: "Gallery", slug: "gallery", type: "mediaMultiple", required: false },
            ],
          },
        ],
        components: [],
      }

      // Without mediaIds, required media skips the Content Type
      const withoutMedia = buildSamplePlan(schema, { perType: 2 })
      expect(withoutMedia.steps).toHaveLength(0)
      expect(withoutMedia.skipped).toHaveLength(1)

      // With mediaIds, media & mediaMultiple become fillable!
      const withMedia = buildSamplePlan(schema, {
        perType: 2,
        mediaIds: ["media-1", "media-2"],
      })
      expect(withMedia.steps).toHaveLength(1)
      expect(withMedia.steps[0].fields).toEqual(["title", "photo", "gallery"])

      const row0 = sampleEntryData(schema.contentTypes[0], withMedia.steps[0].fields, {
        index: 0,
        contentTypeName: "Menu",
        relationIds: () => [],
        mediaIds: ["media-1", "media-2"],
        schema,
      })
      const row1 = sampleEntryData(schema.contentTypes[0], withMedia.steps[0].fields, {
        index: 1,
        contentTypeName: "Menu",
        relationIds: () => [],
        mediaIds: ["media-1", "media-2"],
        schema,
      })
      expect(row0.photo).toBe("media-1")
      expect(row0.gallery).toEqual(["media-1", "media-2"])
      expect(row1.photo).toBe("media-2")
      expect(row1.gallery).toEqual(["media-2", "media-1"])
    })
  })

  describe("Tahap 3: Curated Design System Presets & Guidance Parity", () => {
    it("provides 8 curated OKLCH light/dark presets with next/font and site-settings hex colors", () => {
      expect(DESIGN_PRESETS).toHaveLength(8)
      for (const p of DESIGN_PRESETS) {
        expect(p.fonts.nextFontSnippet).toContain("next/font/google")
        expect(p.cssTokensLight["--primary"]).toContain("oklch(")
        expect(p.cssTokensDark["--background"]).toContain("oklch(")
        expect(p.siteSettingsHex.primaryColorLight).toMatch(/^#[0-9A-Fa-f]{6}$/)
        expect(p.homepageSectionRhythm.length).toBeGreaterThanOrEqual(5)
      }

      expect(getDesignPreset("artisan-fnb")?.name).toBe("Artisan Food & Beverage")
      expect(listDesignPresets("clinic")[0]?.id).toBe("healthcare-trust")
    })

    it("removes the old catalog contradiction from workspace playbook and bumps versions", () => {
      expect(WORKSPACE_MCP_VERSION).toBe("5.4.0")
      expect(GLOBAL_MCP_VERSION).toBe("2.2.0")
      const playbook = buildWorkspacePlaybook("Acme")
      expect(playbook).not.toContain("not through this MCP server")
      expect(playbook).toContain("get_design_presets")
      expect(playbook).toContain("import_media_from_url")
      expect(playbook).toContain("audit_website_quality")
    })
  })

  describe("Tahap 4: Automated UI/UX Quality Gate & Scope Wiring", () => {
    it("grades a well-built Next.js + shadcn site as Grade A", () => {
      const files = [
        { path: "package.json", content: JSON.stringify({ dependencies: { next: "16", "lucide-react": "^0.5" } }) },
        { path: "next.config.ts", content: "export default { images: { remotePatterns: [{ protocol: 'https', hostname: '**' }] } }" },
        { path: "components.json", content: JSON.stringify({ style: "new-york" }) },
        { path: "src/app/globals.css", content: '@import "tailwindcss"; :root { --primary: oklch(0.4 0.1 250); --background: oklch(0.99 0 0); } .dark { --background: oklch(0.14 0 0); }' },
        { path: "src/app/layout.tsx", content: 'import { Inter } from "next/font/google"; const f = Inter({ variable: "--font-sans", subsets: ["latin"] }); export const metadata = { title: "Acme" }; export default function L({ children }: any) { return <html className={f.variable}><body>{children}</body></html> }' },
        { path: "src/app/page.tsx", content: 'import Image from "next/image"; export default function P() { return <main className="bg-background text-foreground px-4 md:px-8"><Image src="https://cdn.sacms.cloud/a.webp" alt="Hero" width={800} height={600} /></main> }' },
        { path: "src/app/not-found.tsx", content: "export default function NF() { return <main>Not found</main> }" },
        { path: "src/app/error.tsx", content: '"use client"; export default function E() { return <main>Error</main> }' },
      ]
      const res = auditWebsiteQuality({
        files,
        siteSettingsPopulated: true,
        mediaCoverage: { hasMediaFields: true, totalEntries: 3, entriesWithMedia: 3, mediaLibraryCount: 3 },
      })
      expect(res.passed).toBe(true)
      expect(res.grade).toBe("A")
      expect(res.score).toBe(100)
      expect(res.blockers).toEqual([])
    })

    it("catches missing next/font, hardcoded bg-white/text-gray-*, placeholder copy, missing remotePatterns, and unsanitized HTML", () => {
      const badFiles = [
        { path: "package.json", content: JSON.stringify({ dependencies: { next: "16" } }) },
        { path: "next.config.ts", content: "export default {}" },
        { path: "src/app/layout.tsx", content: "export default function L({ children }: any) { return <html><body>{children}</body></html> }" },
        {
          path: "src/app/page.tsx",
          // eslint-disable-next-line no-restricted-syntax -- intentional fixture testing hardcoded color detection
          content: `
            import Image from "next/image"
            export default function Page({ html }: { html: string }) {
              return (
                <div className="bg-white text-gray-900 bg-gray-100 border-gray-200 text-slate-600 bg-slate-50 border-slate-200 bg-black">
                  <p>Lorem ipsum dolor sit amet</p>
                  <Image src="https://images.unsplash.com/photo-1" alt="x" width={400} height={300} />
                  <div dangerouslySetInnerHTML={{ __html: html }} />
                </div>
              )
            }
          `,
        },
      ]
      const res = auditWebsiteQuality({ files: badFiles, siteSettingsPopulated: false })
      expect(res.passed).toBe(false)
      expect(["C", "D"]).toContain(res.grade)
      expect(res.blockers.length).toBeGreaterThanOrEqual(4)
      expect(res.checks.find((c) => c.name === "typography_next_font")?.status).toBe("fail")
      expect(res.checks.find((c) => c.name === "semantic_color_usage")?.status).toBe("fail")
      expect(res.checks.find((c) => c.name === "next_image_config")?.status).toBe("fail")
      expect(res.checks.find((c) => c.name === "no_placeholder_copy")?.status).toBe("fail")
      expect(res.checks.find((c) => c.name === "security_and_ux_essentials")?.status).toBe("fail")
    })

    it("registers all new tools in Global scopes, Workspace scopes, and builder profile", () => {
      expect(requiredScopeForTool("list_preview_files")).toBe("read")
      expect(requiredScopeForTool("get_design_presets")).toBe("read")
      expect(requiredScopeForTool("audit_website_quality")).toBe("read")
      expect(requiredScopeForTool("import_demo_media_from_url")).toBe("demo")
      expect(requiredScopeForTool("run_preview_command")).toBe("write")

      expect(WORKSPACE_TOOL_SCOPES.list_preview_files).toBe("read")
      expect(WORKSPACE_TOOL_SCOPES.get_design_presets).toBe("read")
      expect(WORKSPACE_TOOL_SCOPES.audit_website_quality).toBe("read")
      expect(WORKSPACE_TOOL_SCOPES.import_media_from_url).toBe("write")
      expect(WORKSPACE_TOOL_SCOPES.run_preview_command).toBe("write")

      expect(isToolInProfile("get_design_presets", "builder")).toBe(true)
      expect(isToolInProfile("import_media_from_url", "builder")).toBe(true)
      expect(isToolInProfile("list_preview_files", "builder")).toBe(true)
      expect(isToolInProfile("run_preview_command", "builder")).toBe(true)
      expect(isToolInProfile("audit_website_quality", "builder")).toBe(true)
      expect(isToolInProfile("import_media_from_url", "content")).toBe(true)
    })
  })
})
