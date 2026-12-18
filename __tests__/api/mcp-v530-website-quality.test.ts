import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { fetchRemoteMediaSafely, MediaImportError } from "@/lib/infrastructure/media-url-import"
import { buildSamplePlan } from "@/lib/sample-content/plan"
import { sampleEntryData } from "@/lib/sample-content/values"
import { auditWebsiteQuality } from "@/lib/infrastructure/website-quality-audit"
import { requiredScopeForTool } from "@/lib/mcp-global-scopes"
import { WORKSPACE_TOOL_SCOPES } from "@/lib/mcp/workspace/tool-scopes"
import { isToolInProfile } from "@/lib/mcp/workspace/tool-profiles"
import { WORKSPACE_MCP_VERSION, buildWorkspacePlaybook } from "@/lib/mcp/workspace-guidance"
import { GLOBAL_MCP_VERSION } from "@/lib/mcp/global-guidance"

describe("MCP v5.3 Website Quality Upgrades (Tahap 1-4)", () => {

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

    it("removes the old catalog contradiction from workspace playbook and bumps versions", () => {
      expect(WORKSPACE_MCP_VERSION).toBe("6.1.0")
      expect(GLOBAL_MCP_VERSION).toBe("3.1.0")
      const playbook = buildWorkspacePlaybook("Acme")
      expect(playbook).not.toContain("not through this MCP server")
      expect(playbook).toContain("SaCMS does not choose the stack")
      expect(playbook).not.toContain("shadcn")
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

    it("flags placeholder copy and unsanitized HTML in any framework", () => {
      const res = auditWebsiteQuality({
        files: [{ path: "src/routes/+page.svelte", content: "<p>Lorem ipsum dolor sit amet</p>{@html body}" }],
      })
      expect(res.passed).toBe(false)
      expect(res.checks.find((c) => c.name === "no_placeholder_copy")?.status).toBe("fail")
      expect(res.checks.find((c) => c.name === "security_and_ux_essentials")?.status).toBe("fail")
    })

    it("registers all new tools in Global scopes, Workspace scopes, and builder profile", () => {
      expect(requiredScopeForTool("list_preview_files")).toBe("read")
      expect(requiredScopeForTool("audit_website_quality")).toBe("read")
      expect(requiredScopeForTool("import_demo_media_from_url")).toBe("demo")
      expect(requiredScopeForTool("run_preview_command")).toBe("write")

      expect(WORKSPACE_TOOL_SCOPES.list_preview_files).toBe("read")
      expect(WORKSPACE_TOOL_SCOPES.audit_website_quality).toBe("read")
      expect(WORKSPACE_TOOL_SCOPES.import_media_from_url).toBe("write")
      expect(WORKSPACE_TOOL_SCOPES.run_preview_command).toBe("write")

      expect(isToolInProfile("import_media_from_url", "builder")).toBe(true)
      expect(isToolInProfile("list_preview_files", "builder")).toBe(true)
      expect(isToolInProfile("run_preview_command", "builder")).toBe(true)
      expect(isToolInProfile("audit_website_quality", "builder")).toBe(true)
      expect(isToolInProfile("import_media_from_url", "content")).toBe(true)
    })
  })
})
