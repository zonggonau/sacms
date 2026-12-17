import { describe, expect, it } from "vitest"
import { detectFramework } from "@/lib/vercel-client"

const bundle = (deps: Record<string, string>, dev: Record<string, string> = {}) => [
  { name: "package.json", content: JSON.stringify({ dependencies: deps, devDependencies: dev }) },
]

describe("hosting framework detection", () => {
  it.each([
    [{ next: "16" }, "nextjs"],
    [{ astro: "5", vite: "6" }, "astro"],
    [{ "@sveltejs/kit": "2" }, "sveltekit"],
    [{ react: "19", vite: "6" }, "vite"],
    [{ express: "5" }, null],
  ] as [Record<string, string>, string | null][])("%j -> %s", (deps, expected) => {
    expect(detectFramework(bundle(deps))).toBe(expected)
  })

  it("treats a bundle without a readable package.json as a plain site", () => {
    expect(detectFramework([])).toBeNull()
    expect(detectFramework([{ name: "package.json", content: "{" }])).toBeNull()
  })
})
