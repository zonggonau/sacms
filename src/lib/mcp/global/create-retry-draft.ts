import { db } from "@/lib/database"
import { authContext, type ToolResult } from "./context"

// A failed create_website_template keeps its payload for a day, so the next
// attempt sends only what changed instead of the whole schema and every file.

const KIND = "create_website_template_draft"
const TTL_MS = 24 * 60 * 60_000
const MAX_DRAFT_BYTES = 15_000_000

type File = { path: string; content: string; encoding?: string }
type Args = Record<string, unknown> & { files?: File[] }
export type RetryArgs = Args & { retryDraftId?: string; changedFiles?: File[]; deletedFiles?: string[] }

const failure = (message: string): ToolResult => ({
  content: [{ type: "text", text: `❌ ${message}` }],
  structuredContent: { ok: false, code: "RETRY_DRAFT", message },
  isError: true,
})

async function loadDraft(id: string, tokenId: string | null) {
  const row = await db.globalMcpOperation.findFirst({ where: { id, kind: KIND } })
  if (!row || row.tokenId !== tokenId) return null
  if (Date.now() - row.createdAt.getTime() > TTL_MS) return null
  return row.result as Args | null
}

/** Merges a retry onto the stored draft: given values replace stored ones, changedFiles/deletedFiles patch the stored files. */
export function mergeRetry(draft: Args, retry: RetryArgs): Args | string {
  const { retryDraftId: _id, changedFiles, deletedFiles, ...rest } = retry
  const merged: Args = { ...draft }
  for (const [key, value] of Object.entries(rest)) if (value !== undefined) merged[key] = value
  if (changedFiles?.length || deletedFiles?.length) {
    if (rest.files) return "Kirim files ATAU changedFiles/deletedFiles, jangan keduanya."
    if (!Array.isArray(draft.files)) return "Draf ini memakai filesUrl/filesArchiveBase64, jadi tidak punya daftar file untuk di-patch. Kirim filesArchiveBase64 yang sudah diperbaiki."
    const byPath = new Map(draft.files.map((f) => [f.path, f]))
    for (const path of deletedFiles ?? []) byPath.delete(path)
    for (const file of changedFiles ?? []) byPath.set(file.path, file)
    merged.files = [...byPath.values()]
  }
  return merged
}

/** Wraps the create handler: resolves retryDraftId, and stores the payload of a failed attempt. */
export function withRetryDraft<A extends Args>(run: (args: A) => Promise<ToolResult>) {
  return async (input: A & RetryArgs): Promise<ToolResult> => {
    const auth = authContext.getStore()
    let args: Args = input
    if (input.retryDraftId) {
      const draft = await loadDraft(input.retryDraftId, auth?.tokenId ?? null)
      if (!draft) return failure(`Draf '${input.retryDraftId}' tidak ditemukan, sudah lewat 24 jam, atau milik token lain. Kirim ulang payload lengkap.`)
      const merged = mergeRetry(draft, input)
      if (typeof merged === "string") return failure(merged)
      args = merged
    } else if (input.changedFiles || input.deletedFiles) {
      return failure("changedFiles/deletedFiles hanya bisa dipakai bersama retryDraftId dari create yang gagal.")
    }
    const result = await run(args as A)
    if (!result.isError || args.background) return result
    const { background: _bg, ...payload } = args
    const json = JSON.stringify(payload)
    if (json.length > MAX_DRAFT_BYTES) return result
    // Saving the draft is a convenience: any failure here must leave the original error untouched.
    const saved = await Promise.resolve()
      .then(() => db.globalMcpOperation.create({ data: { kind: KIND, tokenId: auth?.tokenId ?? null, status: "failed", result: payload as object, finishedAt: new Date() } }))
      .catch(() => null)
    if (!saved) return result
    const note = `\n\nPayload ini disimpan 24 jam sebagai retryDraftId: "${saved.id}". Panggil lagi create_website_template dengan retryDraftId, name, category, dan HANYA bagian yang diperbaiki (changedFiles/deletedFiles, schema, atau field lain).`
    return { ...result, content: [...result.content, { type: "text", text: note }], structuredContent: { ...((result.structuredContent as object | undefined) ?? {}), retryDraftId: saved.id } }
  }
}
