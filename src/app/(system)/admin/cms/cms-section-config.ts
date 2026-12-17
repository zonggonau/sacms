import {
  Sparkles,
  LayoutTemplate,
  Bot,
  Cpu,
  LayoutGrid,
  Workflow,
  HelpCircle,
  Users,
  MessageSquareQuote,
  Building2,
  Heart,
  Megaphone,
  Info,
  Phone,
  PanelBottom,
  CreditCard,
  Layers,
  type LucideIcon,
} from "lucide-react"

export type CmsFieldType = "text" | "textarea" | "richtext" | "number" | "boolean" | "image"

export interface CmsFieldConfig {
  key: string
  label: string
  type: CmsFieldType
  hint?: string
}

export interface CmsSectionConfig {
  key: string
  label: string
  icon: LucideIcon
  kind: "object" | "array"
  description: string
  fields: CmsFieldConfig[]
  /** Which field's value to show as an array item's collapsed title. */
  itemLabelField?: string
}

/**
 * One entry per editable piece of the shared `sacms-landing-page` data —
 * drives both the SPA's section nav and its generic object/array field
 * renderer, so adding a field here is the only change needed to surface it.
 * Field keys/shapes are taken straight from scripts/seed/seed-all-global.ts'
 * real component schemas, not from the richer (partly unused) fallback
 * shape in src/lib/default-landing-page.ts.
 */
export const CMS_SECTIONS: CmsSectionConfig[] = [
  {
    key: "hero",
    label: "Hero (Beranda)",
    icon: Sparkles,
    kind: "object",
    description: "Headline utama, subheadline, badge, dan tombol CTA di bagian atas halaman Beranda (/).",
    fields: [
      { key: "badge_text", label: "Teks Badge", type: "text" },
      { key: "headline", label: "Headline Utama", type: "text", hint: "Pisahkan kalimat dengan titik (.) untuk animasi typewriter." },
      { key: "subheadline", label: "Subheadline", type: "textarea" },
      { key: "cta_primary", label: "Tombol CTA Utama", type: "text" },
      { key: "cta_secondary", label: "Tombol CTA Sekunder", type: "text" },
    ],
  },
  {
    key: "templates_intro",
    label: "Galeri Template (Intro)",
    icon: LayoutTemplate,
    kind: "object",
    description: "Judul dan deskripsi section Galeri Template di Beranda (/) serta header halaman /templates.",
    fields: [
      { key: "badge", label: "Teks Badge", type: "text" },
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
    ],
  },
  {
    key: "ai_agent_frontend",
    label: "AI IDE & MCP (Beranda)",
    icon: Bot,
    kind: "object",
    description: "Section integrasi Dual MCP, OAuth 2.1, Live Sandbox & AI IDE di Beranda (/).",
    fields: [
      { key: "badge", label: "Teks Badge", type: "text" },
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
    ],
  },
  {
    key: "tech_intro",
    label: "Teknologi Inti (Beranda)",
    icon: Cpu,
    kind: "object",
    description: "Pengantar section Teknologi Inti di Beranda (/) di atas 3 kartu Fitur Utama.",
    fields: [
      { key: "badge", label: "Teks Badge", type: "text" },
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
      { key: "cta_label", label: "Teks Tombol CTA", type: "text" },
    ],
  },
  {
    key: "fitur_header",
    label: "Header Halaman Fitur",
    icon: Layers,
    kind: "object",
    description: "Badge, judul, dan deskripsi bagian hero halaman /fitur.",
    fields: [
      { key: "badge", label: "Teks Badge", type: "text" },
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
    ],
  },
  {
    key: "harga_header",
    label: "Header Halaman Harga",
    icon: CreditCard,
    kind: "object",
    description: "Badge, judul, dan deskripsi bagian hero halaman /harga.",
    fields: [
      { key: "badge", label: "Teks Badge", type: "text" },
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
    ],
  },
  {
    key: "tentang_header",
    label: "Header Halaman Tentang",
    icon: Info,
    kind: "object",
    description: "Badge, judul, dan deskripsi bagian hero halaman /tentang.",
    fields: [
      { key: "badge", label: "Teks Badge", type: "text" },
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
    ],
  },
  {
    key: "features",
    label: "Fitur",
    icon: LayoutGrid,
    kind: "array",
    description: "Daftar fitur unggulan SaCMS yang ditampilkan di halaman utama & Fitur.",
    itemLabelField: "title",
    fields: [
      { key: "icon", label: "Nama Ikon (Lucide)", type: "text", hint: "Contoh: Shield, Zap, Database" },
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
      { key: "tag", label: "Tag", type: "text" },
      { key: "is_main", label: "Fitur Utama", type: "boolean" },
    ],
  },
  {
    key: "workflows",
    label: "Cara Kerja",
    icon: Workflow,
    kind: "array",
    description: "Langkah-langkah alur kerja SaCMS (Daftar → Buat Workspace → ...).",
    itemLabelField: "title",
    fields: [
      { key: "step", label: "Nomor Langkah", type: "text" },
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
      { key: "icon", label: "Nama Ikon (Lucide)", type: "text", hint: "Contoh: UserPlus, Building, Code" },
    ],
  },
  {
    key: "faqs",
    label: "FAQ",
    icon: HelpCircle,
    kind: "array",
    description: "Pertanyaan yang sering diajukan.",
    itemLabelField: "question",
    fields: [
      { key: "question", label: "Pertanyaan", type: "text" },
      { key: "answer", label: "Jawaban", type: "textarea" },
    ],
  },
  {
    key: "owners",
    label: "Tim / Founder",
    icon: Users,
    kind: "array",
    description: "Profil tim inti yang ditampilkan di halaman utama.",
    itemLabelField: "name",
    fields: [
      { key: "name", label: "Nama", type: "text" },
      { key: "role", label: "Jabatan", type: "text" },
      { key: "bio", label: "Bio", type: "textarea" },
      { key: "avatar_url", label: "Foto", type: "image" },
      { key: "linkedin", label: "URL LinkedIn", type: "text" },
    ],
  },
  {
    key: "testimonials",
    label: "Testimoni",
    icon: MessageSquareQuote,
    kind: "array",
    description: "Testimoni pelanggan.",
    itemLabelField: "name",
    fields: [
      { key: "name", label: "Nama", type: "text" },
      { key: "role", label: "Jabatan", type: "text" },
      { key: "company", label: "Perusahaan", type: "text" },
      { key: "content", label: "Isi Testimoni", type: "textarea" },
      { key: "avatar_url", label: "Foto", type: "image" },
      { key: "rating", label: "Rating (1-5)", type: "number" },
    ],
  },
  {
    key: "sectors",
    label: "Sektor",
    icon: Building2,
    kind: "array",
    description: "Sektor/industri target yang ditonjolkan di halaman utama.",
    itemLabelField: "label",
    fields: [
      { key: "icon", label: "Nama Ikon (Lucide)", type: "text", hint: "Contoh: Building2, Landmark, Code2" },
      { key: "label", label: "Label", type: "text" },
      { key: "desc", label: "Deskripsi", type: "textarea" },
    ],
  },
  {
    key: "local_pride",
    label: "Local Pride (Papua)",
    icon: Heart,
    kind: "object",
    description: "Section identitas Papua Tengah di halaman utama.",
    fields: [
      { key: "badge", label: "Teks Badge", type: "text" },
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
    ],
  },
  {
    key: "cta_banner",
    label: "CTA Banner",
    icon: Megaphone,
    kind: "object",
    description: "Banner ajakan mendaftar sebelum footer.",
    fields: [
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
      { key: "button_primary_text", label: "Teks Tombol Utama", type: "text" },
      { key: "button_secondary_text", label: "Teks Tombol Sekunder", type: "text" },
    ],
  },
  {
    key: "about",
    label: "Tentang Kami",
    icon: Info,
    kind: "object",
    description: "Konten halaman Tentang Kami.",
    fields: [
      { key: "title", label: "Judul", type: "text" },
      { key: "description", label: "Deskripsi", type: "richtext" },
      { key: "mission", label: "Misi", type: "textarea" },
      { key: "founded", label: "Tahun Berdiri", type: "text", hint: "Kartu metrik pertama ('Didirikan')." },
      { key: "image", label: "Gambar", type: "image" },
      { key: "metric2_label", label: "Label Metrik 2", type: "text", hint: "Default: Arsitektur" },
      { key: "metric2_value", label: "Nilai Metrik 2", type: "text", hint: "Default: Multi-Tenant" },
      { key: "metric3_label", label: "Label Metrik 3", type: "text", hint: "Default: Protokol API" },
      { key: "metric3_value", label: "Nilai Metrik 3", type: "text", hint: "Default: REST + GraphQL" },
      { key: "metric4_label", label: "Label Metrik 4", type: "text", hint: "Default: Penyimpanan" },
      { key: "metric4_value", label: "Nilai Metrik 4", type: "text", hint: "Default: MinIO Self-Hosted" },
    ],
  },
  {
    key: "whatsapp",
    label: "WhatsApp",
    icon: Phone,
    kind: "object",
    description: "Tombol kontak WhatsApp mengambang.",
    fields: [
      { key: "phone", label: "Nomor Telepon", type: "text", hint: "Format: 62812xxxxxxx" },
      { key: "message", label: "Pesan Awal", type: "textarea" },
      { key: "label", label: "Label Tombol", type: "text" },
      { key: "is_active", label: "Aktif", type: "boolean" },
    ],
  },
  {
    key: "footer",
    label: "Footer",
    icon: PanelBottom,
    kind: "object",
    description: "Teks brand dan copyright di footer.",
    fields: [
      { key: "brand_name", label: "Nama Brand", type: "text" },
      { key: "description", label: "Deskripsi", type: "textarea" },
      { key: "copyright", label: "Teks Copyright", type: "text" },
    ],
  },
]
