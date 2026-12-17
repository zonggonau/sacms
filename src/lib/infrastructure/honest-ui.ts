// Anti "AI template" rules for client websites, shared by the MCP guidance and
// the quality audit. Adapted from a short subset of the MIT-licensed anti-slop
// checklist. Findings are advice only and never block a release.

export const HONEST_UI_RULES = `- Numbers, statistics, awards, certifications and uptime claims come from the CMS or the client. Never invent them.
- Testimonials, client logos and team members are real CMS entries. With no data, hide the section.
- Every button and link does something. No \`href="#"\` or empty \`onClick\`.
- CTAs say what happens next ("Lihat jadwal", "Hubungi via WhatsApp"), not "Get Started", "Learn More" or "Mulai Sekarang".
- No hype words (revolutionary, seamless, next-gen, cutting-edge, effortless, revolusioner). State the concrete benefit.
- No em dashes in visible copy; use a period, comma or colon.
- No sparkle or robot icons and no "AI Powered", "New" or "Beta" pills unless the feature really is that.
- No rainbow or blue-to-purple gradients, neon glows or floating orbs by default.
- Data views have loading, empty and error states.
- Tap targets are at least 44px, focus is visible, and pages do not scroll sideways on mobile.`

type UiFile = { path: string; content: string }

const DEAD_INTERACTION = /href\s*=\s*\{?\s*["'`](?:#|javascript:[^"'`]*)?["'`]|onClick\s*=\s*\{\s*\(\s*\)\s*=>\s*(?:\{\s*\}|null|undefined)\s*\}/
const INVENTED_STAT = /\b\d+(?:[.,]\d+)*\s?(?:(?:k|rb|ribu|jt|juta|m)\s?)?\+\s*(?:users?|customers?|clients?|pelanggan|pengguna|klien|mitra|siswa|anggota|proyek|projects?)\b|\b99[.,]\d+\s?%|["'>]\s*\d+(?:[.,]\d+)?\s?K\+\s*["'<]/i
const HARDCODED_TESTIMONIALS = /\b(?:const|let)\s+(?:testimonials|testimoni)\w*\s*(?::[^=\n]+)?=\s*\[\s*\{/i
const GENERIC_CTA = /[>"'`]\s*(?:get started|learn more|try now|click here|mulai sekarang|coba sekarang|pelajari lebih lanjut|klik di sini)\s*[<"'`]/i
const HYPE_WORD = /\b(?:revolutionary|seamless(?:ly)?|next[- ]generation|cutting[- ]edge|effortless(?:ly)?|game[- ]changer|revolusioner)\b/i
// Only an em dash beside a word: a lone "—" is a common empty-value placeholder.
const EM_DASH_IN_COPY = /[\p{L}\d][ \t]*—|—[ \t]*[\p{L}\d]/u

const RULES: { pattern: RegExp; advice: string }[] = [
  { pattern: DEAD_INTERACTION, advice: 'Tombol/tautan tanpa aksi (href="#" atau onClick kosong). Beri tujuan nyata atau hapus' },
  { pattern: INVENTED_STAT, advice: "Angka klaim ditulis langsung di kode. Ambil dari CMS atau hapus bila tidak bisa dibuktikan" },
  { pattern: HARDCODED_TESTIMONIALS, advice: "Testimoni ditulis langsung di kode. Ambil dari CMS dan sembunyikan bagian ini bila kosong" },
  { pattern: GENERIC_CTA, advice: "Teks tombol generik. Sebutkan apa yang terjadi setelah diklik" },
  { pattern: HYPE_WORD, advice: "Kata bombastis. Ganti dengan manfaat yang konkret" },
  { pattern: EM_DASH_IN_COPY, advice: "Em dash pada teks tampilan. Ganti dengan titik, koma, atau titik dua" },
]

/** Comments are not visible copy; "//" inside a URL is left alone. */
function stripComments(source: string) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1")
}

/** One message per rule that matched, naming up to three files. */
export function findHonestUiIssues(uiFiles: UiFile[]): string[] {
  const visible = uiFiles
    .filter((f) => !/components\/ui\//.test(f.path))
    .map((f) => ({ path: f.path, content: stripComments(f.content) }))

  return RULES.flatMap(({ pattern, advice }) => {
    const hits = visible.filter((f) => pattern.test(f.content)).map((f) => f.path)
    if (hits.length === 0) return []
    const more = hits.length > 3 ? ` (+${hits.length - 3} file lain)` : ""
    return [`${advice}: ${hits.slice(0, 3).join(", ")}${more}.`]
  })
}
