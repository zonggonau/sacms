import path from "node:path"
import { gunzipSync } from "node:zlib"
import JSZip from "jszip"
import { safeFetch } from "@/lib/safe-url"
import { BINARY_ASSET_EXTENSIONS } from "@/lib/validations/website-template"

// Builds a website bundle from a public GitHub repository or a .zip / .tar.gz
// URL, so an agent does not have to send every file as JSON.

export interface BundleFile {
  path: string
  content: string
  encoding?: "base64"
}

const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024
const MAX_UNPACKED_BYTES = 60 * 1024 * 1024
const MAX_FILES = 400
const SKIP = /(^|\/)(node_modules|\.git|\.next|\.nuxt|\.svelte-kit|\.astro|\.vercel|\.turbo|coverage|dist|build|out|__MACOSX)(\/|$)|(^|\/)(\.DS_Store|package-lock\.json|bun\.lockb?|yarn\.lock|pnpm-lock\.yaml)$/
// Real secrets stay out; .env.example documents the variables and is kept.
const SECRET = /(^|\/)\.env(\.(?!example$)[^/]+)?$/
const GITHUB_REPO = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([\w./-]+))?\/?$/

export function archiveUrl(source: string): string {
  const repo = source.match(GITHUB_REPO)
  return repo ? `https://codeload.github.com/${repo[1]}/${repo[2]}/zip/${repo[3] ?? "HEAD"}` : source
}

type Entry = { name: string; data: () => Promise<Buffer> }

const wanted = (name: string) => !SKIP.test(name) && !SECRET.test(name)

async function zipEntries(bytes: Buffer): Promise<Entry[]> {
  const zip = await JSZip.loadAsync(bytes)
  let total = 0
  return Object.values(zip.files).filter((f) => !f.dir && wanted(f.name)).map((f) => {
    total += (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0
    if (total > MAX_UNPACKED_BYTES) throw new Error("Arsip terlalu besar setelah diekstrak.")
    return { name: f.name, data: () => f.async("nodebuffer") }
  })
}

function tarEntries(tar: Buffer): Entry[] {
  const entries: Entry[] = []
  const text = (from: number, length: number) => tar.toString("utf8", from, from + length).replace(/\0[\s\S]*$/, "")
  let longName = ""
  for (let offset = 0; offset + 512 <= tar.length;) {
    const size = parseInt(text(offset + 124, 12).trim() || "0", 8)
    if (!text(offset, 100) || !Number.isFinite(size)) break
    const type = String.fromCharCode(tar[offset + 156])
    const body = tar.subarray(offset + 512, offset + 512 + size)
    if (type === "L") longName = body.toString("utf8").replace(/\0[\s\S]*$/, "")
    else if (type === "x") longName = body.toString("utf8").match(/\d+ path=([^\n]*)\n/)?.[1] ?? longName
    else {
      const prefix = text(offset + 345, 155)
      const name = longName || (prefix ? `${prefix}/${text(offset, 100)}` : text(offset, 100))
      // Regular files only: links and devices are ignored.
      if ((type === "0" || type === "\0") && wanted(name)) entries.push({ name, data: async () => body })
      if (type !== "g") longName = ""
    }
    offset += 512 + Math.ceil(size / 512) * 512
  }
  return entries
}

/** `subdirectory` picks one folder of the archive, for a repository that holds more than the site. */
export async function unpackBundle(bytes: Buffer, subdirectory = ""): Promise<BundleFile[]> {
  let entries: Entry[]
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) entries = await zipEntries(bytes)
  else if (bytes[0] === 0x1f && bytes[1] === 0x8b) entries = tarEntries(gunzipSync(bytes, { maxOutputLength: MAX_UNPACKED_BYTES }))
  else throw new Error("Sumber harus berupa .zip, .tar.gz, atau URL repo GitHub publik.")

  // Archives of a repository wrap everything in one folder.
  const roots = new Set(entries.map((e) => e.name.split("/")[0]))
  const wrapper = roots.size === 1 && entries.every((e) => e.name.includes("/")) ? `${[...roots][0]}/` : ""
  let folder = subdirectory.replace(/^\/+|\/+$/g, "")
  // The archive's single top folder is removed automatically. Naming that same folder as the subdirectory means "the whole archive".
  if (wrapper && folder === wrapper.slice(0, -1)) folder = ""
  // A subdirectory given with the wrapper folder in front ("repo-main/site") also points inside the archive.
  if (wrapper && folder.startsWith(wrapper)) folder = folder.slice(wrapper.length)

  const files: BundleFile[] = []
  for (const entry of entries) {
    let name = entry.name.slice(wrapper.length)
    if (folder) {
      if (!name.startsWith(`${folder}/`)) continue
      name = name.slice(folder.length + 1)
    }
    if (!name || name.startsWith("/") || name.split("/").includes("..")) continue
    const data = await entry.data()
    const binary = (BINARY_ASSET_EXTENSIONS as readonly string[]).includes(path.extname(name).toLowerCase())
    if (!binary && data.includes(0)) throw new Error(`File biner tidak didukung: ${name}`)
    files.push(binary ? { path: name, content: data.toString("base64"), encoding: "base64" } : { path: name, content: data.toString("utf8") })
    if (files.length > MAX_FILES) throw new Error(`Arsip berisi lebih dari ${MAX_FILES} file.`)
  }
  if (!files.length) throw new Error(folder ? `Tidak ada file di folder '${folder}'.` : "Arsip tidak berisi file.")
  return files
}

export async function loadBundleFromUrl(source: string, subdirectory?: string): Promise<BundleFile[]> {
  const response = await safeFetch(archiveUrl(source.trim()), { signal: AbortSignal.timeout(30_000), headers: { "User-Agent": "SaCMS-MCP" } })
  if (!response.ok) throw new Error(`Gagal mengunduh sumber (HTTP ${response.status}). Repo privat tidak didukung, dan pengalihan (redirect) tidak diikuti.`)
  const chunks: Uint8Array[] = []
  let total = 0
  // Stops reading at the limit instead of trusting Content-Length.
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength
    if (total > MAX_DOWNLOAD_BYTES) throw new Error(`Arsip melebihi ${MAX_DOWNLOAD_BYTES / 1024 / 1024}MB.`)
    chunks.push(chunk)
  }
  return unpackBundle(Buffer.concat(chunks), subdirectory)
}
