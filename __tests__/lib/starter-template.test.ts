import { beforeEach, describe, expect, it, vi } from "vitest"
import JSZip from "jszip"

const safeFetch = vi.fn()
vi.mock("@/lib/safe-url", () => ({ safeFetch: (...args: unknown[]) => safeFetch(...args) }))

const settings = new Map<string, string>()
vi.mock("@/lib/database", () => ({
  db: {
    setting: {
      findUnique: async ({ where }: { where: { key: string } }) => (settings.has(where.key) ? { value: settings.get(where.key) } : null),
    },
  },
}))

import {
  loadStarterSnapshot,
  resetStarterCache,
  starterChangeBreach,
  starterLockBreach,
  starterLockFor,
  starterLockViolations,
  StarterUnavailableError,
  templateLockKey,
  workspaceLockKey,
} from "@/lib/infrastructure/starter-template"

const COMMIT = "a".repeat(40)
const ROOT = "sacms-nextjs-starter-aaaaaaa/"

const schemaJson = {
  $comment: "test",
  version: 1,
  components: [{ slug: "hero", name: "Hero", category: null, description: "x", fields: [{ name: "Title", slug: "title", type: "text", required: true }] }],
  singles: [{ slug: "site-settings", name: "Site", description: "x", fields: [{ name: "Name", slug: "name", type: "text", required: false }] }],
}

async function starterZip(extra: Record<string, string | Uint8Array> = {}): Promise<Buffer> {
  const zip = new JSZip()
  zip.folder(ROOT.slice(0, -1))
  zip.file(`${ROOT}package.json`, JSON.stringify({ name: "starter" }))
  zip.file(`${ROOT}app/page.tsx`, "export default function Page() { return null }")
  zip.file(`${ROOT}sacms/schema.json`, JSON.stringify(schemaJson))
  zip.file(`${ROOT}package-lock.json`, "{}")
  zip.file(`${ROOT}node_modules/left-pad/index.js`, "module.exports = 1")
  zip.file(`${ROOT}.git/config`, "[core]")
  zip.file(`${ROOT}public/logo.png`, new Uint8Array([137, 80, 78, 71]))
  for (const [path, content] of Object.entries(extra)) zip.file(`${ROOT}${path}`, content)
  return zip.generateAsync({ type: "nodebuffer" })
}

function respondWith(commit: string, zipBuffer: Buffer) {
  safeFetch.mockImplementation(async (url: string) => {
    if (url.startsWith("https://api.github.com/")) {
      return new Response(JSON.stringify({ sha: commit }), { status: 200 })
    }
    return new Response(new Uint8Array(zipBuffer), { status: 200 })
  })
}

describe("starter snapshot", () => {
  beforeEach(() => {
    safeFetch.mockReset()
    settings.clear()
    resetStarterCache()
  })

  it("downloads the commit's archive, strips the wrapper folder, and skips generated and machine-local files", async () => {
    respondWith(COMMIT, await starterZip())
    const snapshot = await loadStarterSnapshot()

    expect(snapshot.commit).toBe(COMMIT)
    expect(snapshot.files.map((f) => f.path)).toEqual(["app/page.tsx", "package.json", "public/logo.png", "sacms/schema.json"])
    expect(snapshot.files.find((f) => f.path === "public/logo.png")?.encoding).toBe("base64")
    expect(snapshot.files.find((f) => f.path === "package.json")?.encoding).toBe("utf-8")
    expect(snapshot.files.some((f) => f.path.includes("node_modules") || f.path.startsWith(".git"))).toBe(false)
  })

  it("reads sacms/schema.json into the Schema Template bundle shape (singles become Single Types)", async () => {
    respondWith(COMMIT, await starterZip())
    const { schema } = await loadStarterSnapshot()

    expect(schema.contentTypes).toEqual([])
    expect(schema.singleTypes.map((s) => s.slug)).toEqual(["site-settings"])
    expect(schema.components.map((c) => c.slug)).toEqual(["hero"])
  })

  it("fails with StarterUnavailableError when GitHub returns a malformed commit", async () => {
    respondWith("not-a-sha", await starterZip())
    await expect(loadStarterSnapshot()).rejects.toBeInstanceOf(StarterUnavailableError)
  })

  it("fails when the archive has no sacms/schema.json", async () => {
    const zip = new JSZip()
    zip.file(`${ROOT}package.json`, "{}")
    respondWith(COMMIT, await zip.generateAsync({ type: "nodebuffer" }))
    await expect(loadStarterSnapshot()).rejects.toThrow(/sacms\/schema\.json/)
  })

  it("serves the cached snapshot inside the TTL instead of hitting GitHub again", async () => {
    respondWith(COMMIT, await starterZip())
    await loadStarterSnapshot()
    await loadStarterSnapshot()
    expect(safeFetch).toHaveBeenCalledTimes(2) // one commit lookup + one archive download, once
  })
})

describe("starter lock (zone-based)", () => {
  const files = [
    { path: "package.json", content: "{}" },
    { path: "src/app/globals.css", content: ":root {}" },
    { path: "src/app/(site)/page.tsx", content: "export default null" },
    { path: "src/lib/sacms/client.ts", content: "export const client = 1" },
    { path: "src/lib/sanitize.ts", content: "export const clean = (s: string) => s" },
  ]
  const lock = starterLockFor({
    repo: "zonggonau/sacms-starter-template-site",
    commit: COMMIT,
    files: files.map((f) => ({ ...f, encoding: "utf-8" as const })),
    schema: { groups: [], contentTypes: [], singleTypes: [], components: [] },
  })

  it("allows new files, unchanged locked files, AND full customization of UI/theme/package.json files", () => {
    expect(
      starterLockViolations(lock, [
        { path: "package.json", content: '{"dependencies":{"lucide-react":"^0.475.0"}}' },
        { path: "src/app/globals.css", content: ":root { --primary: oklch(0.45 0.16 250); }" },
        { path: "src/app/(site)/page.tsx", content: "export default function CustomHome() { return <main /> }" },
        files[3],
        files[4],
        { path: "src/app/blog/page.tsx", content: "new" },
      ]),
    ).toEqual([])
  })

  it("reports a changed locked core bridge file", () => {
    expect(
      starterLockViolations(lock, [
        files[0],
        files[1],
        files[2],
        { path: "src/lib/sacms/client.ts", content: "tampered" },
        files[4],
      ]),
    ).toEqual(["diubah: src/lib/sacms/client.ts"])
  })

  it("reports a removed locked core bridge file", () => {
    expect(starterLockViolations(lock, [files[0], files[1], files[2], files[3]])).toEqual(["dihapus: src/lib/sanitize.ts"])
  })

  it("returns no breach when no lock exists for the scope", async () => {
    expect(await starterLockBreach(workspaceLockKey("tenant-1"), [{ path: "src/lib/sacms/client.ts", content: "changed" }])).toBeNull()
  })

  it("returns an Indonesian breach message when a locked core bridge file is violated", async () => {
    settings.set(templateLockKey("tpl-1"), JSON.stringify(lock))
    const breach = await starterLockBreach(templateLockKey("tpl-1"), [
      files[0],
      files[1],
      files[2],
      { path: "src/lib/sacms/client.ts", content: "changed" },
      files[4],
    ])
    expect(breach).toMatch(/^Starter template terkunci/)
    expect(breach).toContain("diubah: src/lib/sacms/client.ts")
  })

  it("judges only locked files on partial writes and allows editing open/mergeable UI files", async () => {
    settings.set(workspaceLockKey("t-partial"), JSON.stringify(lock))
    // Editing UI/theme/package.json or adding a new file passes freely.
    expect(
      await starterChangeBreach(workspaceLockKey("t-partial"), [
        { path: "src/app/(site)/page.tsx", content: "custom hero" },
        { path: "src/app/globals.css", content: "custom palette" },
        { path: "app/blog/page.tsx", content: "new" },
      ]),
    ).toBeNull()
    // Editing or deleting a locked core bridge file is refused.
    expect(
      await starterChangeBreach(workspaceLockKey("t-partial"), [{ path: "src/lib/sacms/client.ts", content: "changed" }]),
    ).toMatch(/diubah: src\/lib\/sacms\/client\.ts/)
    expect(
      await starterChangeBreach(workspaceLockKey("t-partial"), [], ["src/lib/sanitize.ts"]),
    ).toMatch(/dihapus: src\/lib\/sanitize\.ts/)
  })

  it("keeps workspace and Website Template locks in separate keys", () => {
    expect(workspaceLockKey("t1")).not.toBe(templateLockKey("t1"))
  })
})

describe("starter SDK guard", () => {
  const manifest = (sdk?: string, extra: object = {}) =>
    JSON.stringify({ dependencies: sdk ? { "@sacms/sdk": sdk } : {}, ...extra })
  const lock = { repo: "r", commit: "c", files: {}, sdkVersion: "2.1.0" }
  const check = (content: string) => starterLockViolations(lock, [{ path: "package.json", content }])

  it("records the version the starter shipped with", () => {
    const snapshot = { repo: "r", commit: "c", schema: {} as never, files: [{ path: "package.json", content: manifest("2.1.0"), encoding: "utf-8" as const }] }
    expect(starterLockFor(snapshot).sdkVersion).toBe("2.1.0")
    expect(starterLockFor({ ...snapshot, files: [{ ...snapshot.files[0], content: manifest() }] }).sdkVersion).toBeUndefined()
  })

  it.each(["2.1.0", "^2.1.0", "~2.1.4", "2.2.0", "3.0.0"])("accepts %s", (spec) => {
    expect(check(manifest(spec))).toEqual([])
  })

  it.each(["2.0.0", "1.9.9", "latest", "file:./sdk", "npm:other@2.1.0", "git+https://example.com/sdk.git"])("rejects %s", (spec) => {
    expect(check(manifest(spec))).toHaveLength(1)
  })

  it("rejects removal, overrides, broken JSON and a missing package.json", () => {
    expect(check(manifest())).toHaveLength(1)
    expect(check(manifest("2.1.0", { overrides: { "@sacms/sdk": "1.0.0" } }))).toHaveLength(1)
    expect(check("{")).toHaveLength(1)
    expect(starterLockViolations(lock, [])).toHaveLength(1)
  })

  it("leaves locks without an SDK version alone", () => {
    expect(starterLockViolations({ repo: "r", commit: "c", files: {} }, [])).toEqual([])
  })
})
