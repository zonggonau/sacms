// Automated UI/UX & Engineering Quality Gate for SaCMS-generated websites.
// Powers `audit_website_quality` (Workspace & Global MCP) and enriches
// `run_release_readiness_check`.

import { findHonestUiIssues } from "./honest-ui"

export interface AuditSourceFile {
  path?: string
  name?: string
  content?: string
  encoding?: string
}

export interface AuditMediaCoverage {
  hasMediaFields: boolean
  totalEntries: number
  entriesWithMedia: number
  mediaLibraryCount?: number
}

export interface QualityAuditCheck {
  name: string
  status: "pass" | "warn" | "fail"
  detail: string
}

export interface WebsiteQualityAuditResult {
  passed: boolean
  grade: "A" | "B" | "C" | "D"
  score: number
  fileCount: number
  blockers: string[]
  warnings: string[]
  recommendations: string[]
  checks: QualityAuditCheck[]
}

const SANITIZER = /(DOMPurify|sanitize)/i

type CodeFile = { path: string; content: string }

/** True when `from` imports `target` through a relative or `@/` path. */
function imports(from: CodeFile, target: CodeFile) {
  const wanted = target.path.replace(/\.[^./]+$/, "").replace(/\/index$/, "")
  return [...from.content.matchAll(/(?:from\s+|import\s*\(\s*)["']((?:\.|@\/)[^"']*)["']/g)].some(([, spec]) => {
    const parts = spec.startsWith("@/") ? [] : from.path.split("/").slice(0, -1)
    for (const part of spec.replace(/^@\//, "").split("/")) {
      if (part === "..") parts.pop()
      else if (part !== ".") parts.push(part)
    }
    const resolved = parts.join("/")
    return wanted === resolved || wanted === `src/${resolved}`
  })
}

/** HTML is often sanitized in a helper the component imports, or in the page that passes it down. */
function sanitizedNearby(file: CodeFile, all: CodeFile[]) {
  return SANITIZER.test(file.content) ||
    all.some((other) => other !== file && SANITIZER.test(other.content) && (imports(file, other) || imports(other, file)))
}

const PLACEHOLDER_PATTERNS = [
  /\blorem\s+ipsum\b/i,
  /\bdolor\s+sit\s+amet\b/i,
  /via\.placeholder\.com/i,
  /\bplacehold\.co\b/i,
  /\bcoming\s+soon\b/i,
]

function normalizePath(f: AuditSourceFile): string {
  return (f.path ?? f.name ?? "").replace(/\\/g, "/").replace(/^\/+/, "")
}

export function auditWebsiteQuality(input: {
  files: AuditSourceFile[]
  siteSettingsPopulated?: boolean
  /** Undefined when the workspace has no database context; from mainSingleTypeReport. */
  homepage?: { unfilled: boolean; emptyFields: string[] }
  mediaCoverage?: AuditMediaCoverage
}): WebsiteQualityAuditResult {
  const checks: QualityAuditCheck[] = []
  const blockers: string[] = []
  const warnings: string[] = []
  const recommendations: string[] = []

  const textFiles = input.files
    .filter((f) => f.encoding !== "base64" && typeof f.content === "string")
    .map((f) => ({ path: normalizePath(f), content: f.content as string }))

  const codeFiles = textFiles.filter((f) => /\.(tsx|jsx|ts|js|mjs|cjs|vue|svelte|astro)$/.test(f.path))
  const uiFiles = textFiles.filter((f) => /\.(tsx|jsx|vue|svelte|astro|html)$/.test(f.path))
  const isNext = textFiles.some((f) => f.path === "package.json" && /"next"\s*:/.test(f.content))

  if (textFiles.length === 0) {
    return {
      passed: false,
      grade: "D",
      score: 0,
      fileCount: 0,
      blockers: ["Tidak ada file frontend yang ditemukan untuk diaudit."],
      warnings: [],
      recommendations: ["Buka Sandbox dengan start_preview atau simpan source frontend terlebih dahulu."],
      checks: [{ name: "source_files", status: "fail", detail: "Bundle source kosong (0 file)." }],
    }
  }

  // next/image remotePatterns check
  const usesNextImage = uiFiles.some((f) => /from\s+["']next\/image["']/.test(f.content) && /<Image\b/.test(f.content))
  const nextConfigFile = textFiles.find((f) => /^next\.config\.(ts|mjs|js|cjs)$/.test(f.path))
  if (usesNextImage) {
    const hasRemotePatterns = !!nextConfigFile && /(remotePatterns|domains|unoptimized\s*:\s*true)/.test(nextConfigFile.content)
    if (hasRemotePatterns) {
      checks.push({ name: "next_image_config", status: "pass", detail: "next/image digunakan dengan konfigurasi images.remotePatterns yang valid." })
    } else {
      checks.push({ name: "next_image_config", status: "fail", detail: "Komponen <Image> dari next/image dipakai, tetapi next.config.* belum mengonfigurasi images.remotePatterns." })
      blockers.push("Konfigurasikan images.remotePatterns di next.config.ts agar gambar CMS/CDN tidak crash saat runtime.")
    }
  } else {
    checks.push({ name: "next_image_config", status: "pass", detail: "Konfigurasi gambar tidak memiliki konflik next/image." })
  }

  // Placeholder copy & fake image URLs check
  const placeholderHits: string[] = []
  for (const f of uiFiles) {
    for (const pat of PLACEHOLDER_PATTERNS) {
      if (pat.test(f.content)) {
        placeholderHits.push(`${f.path} (${pat.source})`)
        break
      }
    }
  }
  if (placeholderHits.length === 0) {
    checks.push({ name: "no_placeholder_copy", status: "pass", detail: "Tidak ditemukan teks Lorem ipsum, Coming soon, atau URL via.placeholder.com." })
  } else {
    checks.push({ name: "no_placeholder_copy", status: "fail", detail: `Placeholder ditemukan di: ${placeholderHits.slice(0, 5).join(", ")}.` })
    blockers.push(`Hapus teks/gambar placeholder di: ${placeholderHits.slice(0, 3).join(", ")}.`)
  }

  // UX, SEO, Responsive & Security hygiene
  const hasMetadata = textFiles.some((f) => /\b(export\s+const\s+metadata|export\s+(?:async\s+)?function\s+generateMetadata)\b|<title[\s>]|useSeoMeta|useHead/.test(f.content))
  const hasResponsive = textFiles.some((f) => /\b(sm:|md:|lg:|xl:)|@media\b|name=["']viewport["']/.test(f.content))
  // Only Next.js has these file conventions; other frameworks handle errors their own way.
  const hasNotFound = !isNext || textFiles.some((f) => /(^|\/)not-found\.(tsx|jsx)$/.test(f.path))
  const hasErrorBoundary = !isNext || textFiles.some((f) => /(^|\/)error\.(tsx|jsx)$/.test(f.path))

  const secBlockers: string[] = []
  const uxWarnings: string[] = []
  for (const f of codeFiles) {
    const isClient = /^\s*["']use client["']/.test(f.content)
    if (
      isClient &&
      /\bprocess\.env\.(?:SACMS_API_KEY|SACMS_FORM_TOKEN|NEXT_PUBLIC_SACMS_API_KEY)\b|\b(?:sacms_live_|sacms_mcp_|sacms_sk_)[a-zA-Z0-9_-]{12,}\b|\b(?:mcp_|sacms_)[a-f0-9]{20,}\b/.test(
        f.content,
      )
    ) {
      secBlockers.push(`Paparan secret/SACMS_API_KEY di client component: ${f.path}`)
    }
    // <style dangerouslySetInnerHTML={{ __html: themeCss(...) }}> injects the SDK's own generated CSS, not user HTML.
    const withoutThemeStyle = f.content.replace(/<style\b[^>]*dangerouslySetInnerHTML=\{\{\s*__html:\s*(?:themeCss|\w*[Tt]heme\w*)\([^)]*\)\s*\}\}[^>]*\/?>/g, "")
    if (/dangerouslySetInnerHTML|\bv-html=|\{@html\s|\bset:html=/.test(withoutThemeStyle) && !sanitizedNearby(f, codeFiles)) {
      secBlockers.push(`HTML mentah (dangerouslySetInnerHTML / v-html) tanpa sanitizer di: ${f.path}`)
    }
  }
  if (!hasMetadata) uxWarnings.push("Tambahkan export metadata / generateMetadata untuk SEO.")
  if (!hasResponsive) uxWarnings.push("Tambahkan viewport dan aturan responsif agar tampilan mobile rapi.")
  if (!hasNotFound) uxWarnings.push("Tambahkan halaman not-found.tsx yang ter-styling rapi.")
  if (!hasErrorBoundary) uxWarnings.push("Tambahkan error.tsx untuk menangani kegagalan API secara anggun.")

  if (secBlockers.length > 0) {
    checks.push({ name: "security_and_ux_essentials", status: "fail", detail: secBlockers.join("; ") })
    blockers.push(...secBlockers)
  } else if (uxWarnings.length > 0) {
    checks.push({ name: "security_and_ux_essentials", status: "warn", detail: uxWarnings.join(" ") })
    warnings.push(...uxWarnings)
  } else {
    checks.push({ name: "security_and_ux_essentials", status: "pass", detail: "SEO metadata, responsivitas, not-found.tsx, error.tsx, dan sanitasi keamanan lengkap." })
  }

  // Branding & Media coverage (when DB context is provided)
  if (input.siteSettingsPopulated !== undefined || input.mediaCoverage !== undefined) {
    const brandIssues: string[] = []
    if (input.siteSettingsPopulated === false) {
      brandIssues.push("Single Type 'site-settings' masih kosong (isi brand-name, warna hex, logo).")
    }
    const mc = input.mediaCoverage
    if (mc && mc.hasMediaFields) {
      if (mc.totalEntries > 0 && mc.entriesWithMedia === 0) {
        brandIssues.push(`0/${mc.totalEntries} entri memiliki media terlampir — impor foto nyata lewat import_media_from_url lalu isi field media.`)
      } else if (mc.totalEntries >= 4 && mc.entriesWithMedia / mc.totalEntries < 0.5) {
        brandIssues.push(`Hanya ${mc.entriesWithMedia}/${mc.totalEntries} entri yang memiliki media — kurang dari separuh. Lengkapi gambar agar demo tidak terlihat kosong.`)
      } else if (mc.totalEntries === 0 && (mc.mediaLibraryCount ?? 0) === 0) {
        brandIssues.push("Belum ada konten maupun gambar di Media Library.")
      }
    }

    if (brandIssues.length === 0) {
      checks.push({ name: "media_and_branding", status: "pass", detail: "Branding site-settings dan cakupan media konten sudah terisi dengan baik." })
    } else {
      checks.push({ name: "media_and_branding", status: "warn", detail: brandIssues.join(" ") })
      warnings.push(...brandIssues)
      recommendations.push("Impor foto nyata via import_media_from_url / import_demo_media_from_url dan kirim mediaIds ke seed_sample_content.")
    }
  }

  if (input.homepage) {
    const { unfilled, emptyFields } = input.homepage
    if (unfilled) {
      const detail = `Single Type 'homepage' (Beranda) belum berisi data asli${emptyFields.length ? `; field kosong: ${emptyFields.join(", ")}` : ""}. Isi dulu lewat update_single_type_content (workspace) atau update_demo_single_type_entry (template), lalu pastikan halaman depan membacanya.`
      checks.push({ name: "homepage_content", status: "fail", detail })
      blockers.push(detail)
    } else if (emptyFields.length) {
      const detail = `Field Beranda masih kosong: ${emptyFields.join(", ")}. Isi, atau pastikan bagian itu memang tidak dipakai.`
      checks.push({ name: "homepage_content", status: "warn", detail })
      warnings.push(detail)
    } else {
      checks.push({ name: "homepage_content", status: "pass", detail: "Semua field Beranda sudah terisi." })
    }
  }

  // Compute score & grade
  const passCount = checks.filter((c) => c.status === "pass").length
  const warnCount = checks.filter((c) => c.status === "warn").length
  const rawScore = Math.round(((passCount + warnCount * 0.55) / checks.length) * 100)
  const score = blockers.length > 0 ? Math.min(rawScore, 69) : rawScore

  const grade: "A" | "B" | "C" | "D" =
    blockers.length === 0 && score >= 88
      ? "A"
      : blockers.length === 0 && score >= 72
        ? "B"
        : score >= 55
          ? "C"
          : "D"

  // Added after scoring: copy advice must never change the score or block a release.
  const honestIssues = findHonestUiIssues(uiFiles)
  if (honestIssues.length === 0) {
    checks.push({ name: "honest_ui_copy", status: "pass", detail: "Tidak ditemukan tombol mati, klaim angka/testimoni di kode, CTA generik, kata bombastis, atau em dash." })
  } else {
    checks.push({ name: "honest_ui_copy", status: "warn", detail: honestIssues.join(" ") })
    warnings.push(...honestIssues)
  }

  return {
    passed: blockers.length === 0 && score >= 72,
    grade,
    score,
    fileCount: input.files.length,
    blockers,
    warnings,
    recommendations,
    checks,
  }
}
