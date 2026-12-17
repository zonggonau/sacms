import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { DEV_SERVER, npmScriptCommand } from "@/lib/infrastructure/preview-commands"
import { publicSacmsEnv } from "@/lib/infrastructure/public-env"

const script = Buffer.from(DEV_SERVER.match(/echo (\S+) \| base64 -d/)![1], "base64").toString()

describe("preview of a site without package.json", () => {
  it("serves static files, hides dotfiles, and falls back only when vercel.json asks", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sacms-static-"))
    writeFileSync(join(dir, "index.html"), "<h1>Beranda</h1>")
    mkdirSync(join(dir, "tentang"))
    writeFileSync(join(dir, "tentang", "index.html"), "Tentang")
    writeFileSync(join(dir, ".env"), "SECRET=1")
    const port = 20000 + Math.floor(Math.random() * 20000)
    const server = spawn(process.execPath, ["-e", script.replace("listen(3000", `listen(${port}`)], { cwd: dir })
    const get = async (path: string) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`)
      return { status: response.status, body: await response.text() }
    }
    try {
      await expect.poll(() => get("/").then((r) => r.status).catch(() => 0), { timeout: 10_000 }).toBe(200)
      expect((await get("/tentang")).body).toBe("Tentang")
      expect((await get("/.env")).status).toBe(404)
      expect((await get("/..%2f..%2fetc/passwd")).status).toBe(404)
      expect((await get("/tidak-ada")).status).toBe(404)
      writeFileSync(join(dir, "vercel.json"), JSON.stringify({ rewrites: [{ source: "/(.*)", destination: "/index.html" }] }))
      expect((await get("/tidak-ada")).body).toContain("Beranda")
    } finally {
      server.kill()
      await new Promise((resolve) => server.once("exit", resolve))
      rmSync(dir, { recursive: true, force: true })
    }
  }, 20_000)
})

describe("preview command results", () => {
  it("keeps the exit code of the npm script after trimming its output", () => {
    // Stands in for npm so the shell logic is tested without running a package.
    const command = npmScriptCommand("build", 5).replace("npm run build", "false")
    expect(command).toContain("exit $c")
    const dir = mkdtempSync(join(tmpdir(), "sacms-cmd-"))
    writeFileSync(join(dir, "package.json"), "{}")
    const result = spawnSync("sh", ["-c", command], { cwd: dir })
    if (!result.error) expect(result.status).toBe(1)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("public env names", () => {
  it("gives each bundler the URL and slug, never a key", () => {
    const env = publicSacmsEnv("https://cms.example/", "toko")
    expect(env.VITE_SACMS_API_URL).toBe("https://cms.example")
    expect(env.PUBLIC_SACMS_TENANT).toBe("toko")
    expect(Object.keys(env).some((key) => key.includes("KEY"))).toBe(false)
  })
})
