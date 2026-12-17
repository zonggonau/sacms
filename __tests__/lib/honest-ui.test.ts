import { describe, expect, it } from "vitest"
import { findHonestUiIssues } from "@/lib/infrastructure/honest-ui"
import { auditWebsiteQuality } from "@/lib/infrastructure/website-quality-audit"

const page = (content: string) => [{ path: "src/app/page.tsx", content }]

describe("honest UI findings", () => {
  it.each([
    ['<a href="#">Daftar</a>', "tanpa aksi"],
    ["<button onClick={() => {}}>Kirim</button>", "tanpa aksi"],
    ["<p>10.000+ pelanggan puas</p>", "Angka klaim"],
    ["<span>99,9% uptime</span>", "Angka klaim"],
    ['const testimonials = [\n  { name: "Budi" },\n]', "Testimoni"],
    ["<Button>\n  Get Started\n</Button>", "generik"],
    ["<h1>A seamless experience</h1>", "bombastis"],
    ["<p>Cepat — mudah</p>", "Em dash"],
  ])("flags %s", (source, expected) => {
    const issues = findHonestUiIssues(page(source))
    expect(issues).toHaveLength(1)
    expect(issues[0]).toContain(expected)
  })

  it("ignores comments, real links, empty-value dashes and shadcn primitives", () => {
    const clean = [
      "// TODO — seamless later",
      "{/* Get Started — placeholder */}",
      '<a href="#kontak">Hubungi via WhatsApp</a>',
      '<a href="https://example.com/a">Lihat jadwal</a>',
      '<td>{price ?? "—"}</td>',
    ].join("\n")
    expect(findHonestUiIssues(page(clean))).toEqual([])
    expect(findHonestUiIssues([{ path: "src/components/ui/button.tsx", content: '<a href="#">x</a>' }])).toEqual([])
  })

  it("warns without changing the score or blocking", () => {
    const before = auditWebsiteQuality({ files: page("<main>Jadwal</main>") })
    const after = auditWebsiteQuality({ files: page('<main><a href="#">Get Started</a></main>') })
    expect(after.score).toBe(before.score)
    expect(after.blockers).toEqual(before.blockers)
    expect(after.checks.find((c) => c.name === "honest_ui_copy")?.status).toBe("warn")
  })
})
