import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/database", () => ({ db: {} }))
vi.mock("@/lib/mcp/global/context", () => ({ authContext: { getStore: () => undefined } }))

import { mergeRetry } from "@/lib/mcp/global/create-retry-draft"

const draft = { name: "RSUD", category: "Health", dryRun: true, files: [{ path: "a.ts", content: "1" }, { path: "b.ts", content: "2" }], schema: { contentTypes: [] } }

describe("retrying a failed create from its draft", () => {
  it("patches files and lets given values win", () => {
    const merged = mergeRetry(draft, { retryDraftId: "x", name: "RSUD", category: "Health", dryRun: false, changedFiles: [{ path: "b.ts", content: "fixed" }, { path: "c.ts", content: "3" }], deletedFiles: ["a.ts"] })
    expect(merged).toMatchObject({ dryRun: false, schema: { contentTypes: [] } })
    expect((merged as { files: { path: string; content: string }[] }).files).toEqual([{ path: "b.ts", content: "fixed" }, { path: "c.ts", content: "3" }])
  })
  it("keeps stored values that the retry leaves out", () => {
    expect(mergeRetry(draft, { retryDraftId: "x", name: "RSUD", category: "Health" })).toMatchObject({ dryRun: true, files: draft.files })
  })
  it("refuses file patches on a draft without a file list", () => {
    expect(typeof mergeRetry({ name: "x", filesArchiveBase64: "..." }, { changedFiles: [{ path: "a", content: "" }] })).toBe("string")
  })
})
