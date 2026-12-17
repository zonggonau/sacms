import { describe, expect, it, vi } from "vitest"
vi.mock("server-only", () => ({}))

import { slugNotes, toFieldSlug, writeFailureMessage } from "@/lib/mcp/workspace/context"
import { deriveWorkspaceProjectStatus, type WorkspaceProjectFacts } from "@/lib/project-status"

describe("field slugs", () => {
  it("keeps underscores and reports anything it changes", () => {
    expect(toFieldSlug("cover_alt")).toBe("cover_alt")
    expect(slugNotes("produk", [{ slug: "cover_alt" }])).toBe("")
    expect(slugNotes("Produk Baru", [{ slug: "Harga Jual" }])).toContain("Produk Baru → produk-baru, Harga Jual → harga-jual")
  })
})

describe("writeFailureMessage", () => {
  it("names the failing fields", () => {
    expect(writeFailureMessage({ message: "Validation failed", details: { title: "Required" } })).toBe("Validation failed (title: Required)")
  })
})

describe("project status after a tagged version", () => {
  const facts: WorkspaceProjectFacts = {
    contentTypeCount: 1, singleTypeCount: 1, componentCount: 0, entryCount: 3, hasSite: false,
    schemaFinalized: false, appliedTemplateId: null, hasStarterLock: true, hasDeploymentSource: true,
    run: { id: "run_1", stage: "released", lastError: null }, preview: null,
  }

  it("is not live without a URL and stops asking the agent to wait", () => {
    const status = deriveWorkspaceProjectStatus(facts)
    expect(status.phases.find((p) => p.id === "live")?.status).toBe("pending")
    expect(status.phases.find((p) => p.id === "promote")?.status).toBe("pending")
    expect(status.next).toBeNull()
    expect(status.blockers.map((b) => b.code)).toContain("HOSTING_PENDING")
  })
})
