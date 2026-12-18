import { gzipSync } from "node:zlib"
import JSZip from "jszip"
import { describe, expect, it } from "vitest"
import { archiveUrl, unpackBundle } from "@/lib/infrastructure/bundle-from-url"
import { frontendScaffold } from "@/lib/infrastructure/frontend-scaffold"
import { previewRoutePaths, toRouteCheck } from "@/lib/infrastructure/preview-route-paths"
import { websiteTemplateFilesSchema } from "@/lib/validations/website-template"
import { generateTypeScript } from "@/lib/typescript-types"

function tar(files: Record<string, string>) {
  const blocks = Object.entries(files).flatMap(([name, content]) => {
    const header = Buffer.alloc(512)
    header.write(name, 0)
    header.write(Buffer.byteLength(content).toString(8).padStart(11, "0"), 124)
    header.write("0", 156)
    const body = Buffer.alloc(Math.ceil(Buffer.byteLength(content) / 512) * 512)
    body.write(content)
    return [header, body]
  })
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]))
}

describe("website bundle from a repository or archive", () => {
  const files = {
    "repo-main/index.html": "<h1>Halo</h1>",
    "repo-main/src/app.js": "export {}",
    "repo-main/.env": "SECRET=1",
    "repo-main/.env.local": "SECRET=2",
    "repo-main/.env.example": "A=",
    "repo-main/node_modules/x/index.js": "x",
    "repo-main/package-lock.json": "{}",
  }
  const expected = [".env.example", "index.html", "src/app.js"]

  it("reads .tar.gz and .zip, drops the wrapper folder, build output and secrets", async () => {
    const zip = new JSZip()
    for (const [name, content] of Object.entries(files)) zip.file(name, content)
    for (const bytes of [tar(files), await zip.generateAsync({ type: "nodebuffer" })]) {
      expect((await unpackBundle(bytes)).map((f) => f.path).sort()).toEqual(expected)
    }
  })

  it("can take one folder, and rejects what is not an archive", async () => {
    expect((await unpackBundle(tar(files), "src")).map((f) => f.path)).toEqual(["app.js"])
    await expect(unpackBundle(Buffer.from("<html>"))).rejects.toThrow(".zip")
    await expect(unpackBundle(tar(files), "tidak-ada")).rejects.toThrow("tidak-ada")
  })

  it("turns a GitHub repository URL into its archive", () => {
    expect(archiveUrl("https://github.com/acme/site")).toBe("https://codeload.github.com/acme/site/zip/HEAD")
    expect(archiveUrl("https://github.com/acme/site.git/")).toBe("https://codeload.github.com/acme/site/zip/HEAD")
    expect(archiveUrl("https://github.com/acme/site/tree/dev")).toBe("https://codeload.github.com/acme/site/zip/dev")
    expect(archiveUrl("https://example.com/site.zip")).toBe("https://example.com/site.zip")
  })
})

describe("frontend scaffold", () => {
  it("is a valid bundle for both kinds, and never puts a key in browser code", () => {
    for (const framework of ["next", "html"] as const) {
      const files = frontendScaffold(framework, "https://cms.example/", "toko")
      expect(websiteTemplateFilesSchema.safeParse(files).success).toBe(true)
    }
    const html = frontendScaffold("html", "https://cms.example/", "toko").map((f) => f.content).join("\n")
    expect(html).toContain('const TENANT = "toko"')
    expect(html).not.toMatch(/Authorization|SACMS_API_KEY/)
  })
})

describe("route checks with an expected status", () => {
  it("accepts a plain path or a path with its status", () => {
    const routes = previewRoutePaths.parse(["/", { path: "/hilang", expectStatus: 404 }])
    expect(routes.map(toRouteCheck)).toEqual([{ path: "/" }, { path: "/hilang", expectStatus: 404 }])
    expect(previewRoutePaths.safeParse(["//evil.example"]).success).toBe(false)
  })
})

describe("TypeScript types from the schema", () => {
  it("maps fields to the public REST shape", () => {
    const code = generateTypeScript({
      components: [{ slug: "cta", fields: [{ slug: "label", type: "text", required: true }] }],
      contentTypes: [{ slug: "posts", fields: [
        { slug: "title", type: "text", required: true },
        { slug: "state", type: "select", options: { choices: ["a", { value: "b" }] } },
        { slug: "author", type: "relation", relationSlug: "authors", options: { relationType: "manyToMany" } },
        { slug: "block", type: "component", options: { componentSlug: "cta" } },
        { slug: "secret", type: "password" },
      ] }, { slug: "authors", fields: [] }],
      singleTypes: [{ slug: "site-settings", fields: [{ slug: "brand-name", type: "text" }] }],
    })
    expect(code).toContain("export interface Posts {\n  id: string\n  title: string\n  state?: \"a\" | \"b\"")
    expect(code).toContain("author?: Array<string | Authors>")
    expect(code).toContain("block?: Cta")
    expect(code).toContain('"brand-name"?: string')
    expect(code).toContain('"site-settings": SiteSettings')
    expect(code).not.toContain("secret")
  })
})

describe("TypeScript types: repeatable components and member relations", () => {
  it("types a repeatable component as an array and a member relation as a union", () => {
    const code = generateTypeScript({
      components: [{ slug: "jadwal", fields: [{ slug: "hari", type: "text" }] }],
      contentTypes: [{ slug: "dokter", fields: [
        { slug: "jadwal", type: "component", options: { componentSlug: "jadwal", repeatable: true } },
        { slug: "profil", type: "component", options: { componentSlug: "jadwal" } },
        { slug: "pasien", type: "relation", options: { targetModel: "member", relationType: "manyToOne" } },
      ] }],
    })
    expect(code).toContain("jadwal?: Array<Jadwal>")
    expect(code).toContain("profil?: Jadwal\n")
    expect(code).toContain("pasien?: string | SaCMSMember")
  })
})

describe("submission inbox demo status", () => {
  it("seeds visitor-submission types as drafts", async () => {
    const { isSubmissionInbox } = await import("@/lib/infrastructure/demo-tenant")
    for (const slug of ["pendaftaran-online", "pengaduan", "kontak", "contact-messages"]) expect(isSubmissionInbox(slug)).toBe(true)
    for (const slug of ["berita", "dokter", "poliklinik"]) expect(isSubmissionInbox(slug)).toBe(false)
  })
})

describe("archive subdirectory that names the archive's own top folder", () => {
  it("treats it as the whole archive", async () => {
    const bytes = tar({ "site/index.html": "<h1>a</h1>", "site/app.js": "1" })
    expect((await unpackBundle(bytes, "site")).map((f) => f.path).sort()).toEqual(["app.js", "index.html"])
    expect((await unpackBundle(bytes)).map((f) => f.path).sort()).toEqual(["app.js", "index.html"])
  })
})
