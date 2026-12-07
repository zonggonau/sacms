import type { CmsSectionConfig } from "./cms-section-config"

/**
 * Data default lengkap untuk seluruh 11 section CMS Frontend (/admin/cms)
 * pada entri `sacms-landing-page`.
 *
 * Disusun berdasarkan kapabilitas nyata SaCMS:
 * - Hybrid Multi-Tenant PostgreSQL 17 & Dedicated Appliance (BYODB/BYOS)
 * - Dual MCP Server (Global & Workspace) untuk AI IDE + deploy_to_sacms
 * - Visual Schema Builder, Website Templates & AI Schema Generator
 * - Dynamic REST API (Strapi-style filters) & GraphQL + Upstash Redis Cache
 * - Vercel-style Custom Domain Edge Routing & DNS Verification
 * - Workflow Editorial, RBAC, 2FA, Audit Log, Webhook DLQ & Midtrans Billing
 */
export const DEFAULT_CMS_LANDING_JSON = {
  features: [
    {
      icon: "Layers",
      title: "Arsitektur Hybrid Multi-Tenant & Dedicated Appliance",
      description:
        "Mulai hemat dengan Shared Pool multi-tenant yang terisolasi ketat di level query, atau tingkatkan kapan saja ke Dedicated PostgreSQL 17 + MinIO Storage Appliance dan opsi BYODB/BYOS untuk kepatuhan data enterprise.",
      tag: "Core Infrastructure",
      is_main: true,
    },
    {
      icon: "Bot",
      title: "MCP Server Native untuk AI IDE & Otomasi Website",
      description:
        "Hubungkan Antigravity, Claude, ChatGPT, atau VS Code langsung ke SaCMS lewat Dual MCP (Global & Workspace). AI dapat merancang skema, mengisi konten awal, membuat frontend Next.js, hingga deploy otomatis ke SaCMS Hosting.",
      tag: "AI & MCP",
      is_main: true,
    },
    {
      icon: "LayoutTemplate",
      title: "Galeri Website Template Siap Pakai",
      description:
        "Jelajahi katalog template website modern dengan live demo interaktif. Terapkan ke workspace hanya dengan satu klik — skema CMS, single types, dan frontend langsung terpasang otomatis.",
      tag: "Starter Kits",
      is_main: true,
    },
    {
      icon: "Database",
      title: "Visual Schema Builder, REST API & Dynamic GraphQL",
      description:
        "Rancang Content Types, Single Types, dan Global Components secara visual tanpa menulis migrasi manual. Konsumsi data lewat REST API (filter canggih ala Strapi + full-text search) maupun GraphQL dinamis dengan cache Upstash Redis.",
      tag: "Headless API",
      is_main: false,
    },
    {
      icon: "Globe",
      title: "Custom Domain & Edge Routing ala Vercel",
      description:
        "Pasang domain atau subdomain kustom untuk setiap workspace dengan verifikasi DNS otomatis (A-Record Apex, CNAME Subdomain, dan TXT Challenge) serta routing Edge berkecepatan tinggi.",
      tag: "Domains & Edge",
      is_main: false,
    },
    {
      icon: "ShieldCheck",
      title: "Workflow Editorial, RBAC Granular & Audit Log",
      description:
        "Atur alur publikasi terstruktur (Draft → In Review → Approved → Scheduled → Published → Archived), hak akses peran tim yang detail, autentikasi 2FA, dan catatan audit keamanan lengkap.",
      tag: "Governance",
      is_main: false,
    },
    {
      icon: "CreditCard",
      title: "Billing & Monetisasi Otomatis via Midtrans",
      description:
        "Kelola paket langganan workspace, kuota API & storage, add-on kapasitas, serta top-up AI Credits secara otomatis menggunakan Midtrans Snap (QRIS, Virtual Account, dan Kartu Kredit).",
      tag: "Billing",
      is_main: false,
    },
    {
      icon: "Webhook",
      title: "Webhook Real-Time & Dead Letter Queue (DLQ)",
      description:
        "Sinkronkan perubahan konten ke berbagai aplikasi eksternal secara asinkron dengan penjadwalan retry otomatis dan log pengiriman real-time untuk memastikan tidak ada event yang terlewat.",
      tag: "Integrations",
      is_main: false,
    },
    {
      icon: "HardDrive",
      title: "Object Storage Mandiri (R2 / S3 / MinIO)",
      description:
        "Simpan gambar, dokumen, dan aset media secara aman di Cloudflare R2, AWS S3, atau MinIO self-hosted lengkap dengan manajemen folder dan pembuatan thumbnail otomatis.",
      tag: "Media Storage",
      is_main: false,
    },
  ],
  workflows: [
    {
      step: "1",
      title: "Daftar & Buat Workspace",
      description:
        "Buat akun gratis dan dirikan workspace terpisah untuk setiap website, produk digital, atau proyek klien dari satu dashboard terpusat.",
      icon: "PlusCircle",
    },
    {
      step: "2",
      title: "Rancang Skema atau Pilih Template",
      description:
        "Gunakan Visual Content-Type Builder, AI Schema Generator, atau terapkan Website Template siap pakai beserta struktur datanya dalam satu klik.",
      icon: "Database",
    },
    {
      step: "3",
      title: "Kelola Konten & Kolaborasi Tim",
      description:
        "Undang editor dan reviewer dengan kontrol akses RBAC, lengkapi konten dengan bantuan AI Content Assist, lalu jadwalkan publikasi otomatis.",
      icon: "FileEdit",
    },
    {
      step: "4",
      title: "Konsumsi API & Deploy Custom Domain",
      description:
        "Ambil konten via REST API atau GraphQL dengan API Key terenkripsi, atau deploy frontend Next.js langsung lewat MCP lalu hubungkan ke domain Anda sendiri.",
      icon: "Rocket",
    },
  ],
  faqs: [
    {
      question: "Apa keunggulan SaCMS dibandingkan Headless CMS seperti Strapi?",
      answer:
        "Strapi umumnya membutuhkan satu instance server terpisah untuk setiap klien. SaCMS dirancang dari awal sebagai platform SaaS multi-tenant native: Anda dapat mengelola banyak workspace klien dari satu panel, sekaligus tetap memiliki opsi isolasi Dedicated PostgreSQL 17 + MinIO Appliance untuk kebutuhan enterprise.",
    },
    {
      question: "Bagaimana cara kerja integrasi AI IDE melalui MCP Server di SaCMS?",
      answer:
        "SaCMS menyediakan Global MCP dan Workspace MCP yang mendukung OAuth2 PKCE maupun API token. AI IDE seperti Antigravity, Claude, ChatGPT, atau VS Code dapat langsung membaca skema, membuat Content Type, mengisi konten contoh, hingga mem-build dan men-deploy frontend Next.js ke SaCMS Hosting.",
    },
    {
      question: "Apakah data antar workspace atau klien benar-benar aman dan terisolasi?",
      answer:
        "Ya. Pada mode shared pool, seluruh query konten dan media diisolasi secara ketat berdasarkan tenantId, didukung RBAC, enkripsi API key, rate limiting Upstash Redis, serta audit log. Untuk kebutuhan regulasi ketat, tersedia pula mode Dedicated Database & Storage (BYODB/BYOS).",
    },
    {
      question: "Metode pembayaran apa saja yang didukung untuk langganan dan top-up?",
      answer:
        "SaCMS terintegrasi langsung dengan Midtrans Snap untuk pembayaran otomatis di Indonesia, mendukung QRIS, Virtual Account berbagai bank, e-wallet, hingga kartu kredit beserta riwayat invoice yang transparan.",
    },
    {
      question: "Bisakah saya menggunakan domain sendiri untuk API atau website workspace?",
      answer:
        "Bisa. Setiap workspace mendukung manajemen custom domain ala Vercel baik untuk root/apex domain (A-Record + TXT) maupun subdomain (CNAME + TXT), dengan verifikasi DNS otomatis dan routing di level Edge.",
    },
    {
      question: "Apakah SaCMS mendukung workflow approval sebelum konten tayang?",
      answer:
        "Ya. SaCMS memiliki state machine publikasi lengkap mulai dari Draft, In Review, Approved, Scheduled, Published, hingga Archived dan Rejected, sehingga tim editorial dan reviewer dapat bekerja rapi tanpa risiko salah tayang.",
    },
  ],
  owners: [
    {
      name: "Tim Inti SaCMS",
      role: "Founder & Cloud Architecture",
      bio: "Membangun infrastruktur Headless CMS multi-tenant modern dan ekosistem AI-ready MCP dari Nabire, Papua Tengah untuk developer, UMKM, dan instansi di seluruh Indonesia.",
      avatar_url: "",
      linkedin: "",
    },
  ],
  testimonials: [
    {
      name: "Raka Pratama",
      role: "Lead Full-Stack Engineer",
      company: "Studio Digital Nusantara",
      content:
        "Dengan dual MCP SaCMS, tim kami bisa merancang skema CMS dan men-deploy frontend Next.js klien dalam hitungan jam, bukan minggu. Tidak perlu lagi setup VPS terpisah untuk setiap proyek.",
      avatar_url: "",
      rating: 5,
    },
    {
      name: "Nadia Kusuma",
      role: "Head of Digital Operations",
      company: "Media Daerah Terpadu",
      content:
        "Alur Draft → In Review → Scheduled Publish membuat tim redaksi bekerja jauh lebih disiplin. Semua perubahan tercatat jelas di audit log.",
      avatar_url: "",
      rating: 5,
    },
    {
      name: "Yusuf Tabuni",
      role: "IT Infrastructure Lead",
      company: "Layanan Publik Daerah",
      content:
        "Opsi Dedicated PostgreSQL dan MinIO Appliance memberi ketenangan soal kedaulatan data instansi, sementara pengelolaan domain kustomnya semudah platform cloud modern.",
      avatar_url: "",
      rating: 5,
    },
  ],
  sectors: [
    {
      icon: "Landmark",
      label: "Pemerintahan & Layanan Publik",
      desc: "Portal informasi daerah, transparansi publik, dan sistem layanan terpadu dengan keamanan data terisolasi.",
    },
    {
      icon: "Code2",
      label: "Agensi Digital & Software House",
      desc: "Kelola puluhan hingga ratusan website klien dari satu dashboard multi-tenant lengkap dengan template siap pakai.",
    },
    {
      icon: "ShoppingBag",
      label: "UMKM, Ritel & Katalog Bisnis",
      desc: "Kelola katalog produk, cabang, promo, dan halaman profil usaha yang cepat terindeks SEO.",
    },
    {
      icon: "Newspaper",
      label: "Media, Berita & Publikasi",
      desc: "Workflow redaksi multi-tahap, penjadwalan artikel otomatis, serta distribusi konten cepat lewat REST & GraphQL.",
    },
    {
      icon: "GraduationCap",
      label: "Pendidikan & Akademik",
      desc: "Website kampus, sekolah, portal berita akademik, dan repositori pengumuman terstruktur.",
    },
    {
      icon: "Palmtree",
      label: "Pariwisata & Ekonomi Kreatif",
      desc: "Promosi destinasi wisata, direktori UMKM lokal, dan konten multibahasa untuk menjangkau wisatawan global.",
    },
  ],
  local_pride: {
    badge: "Dibangun di Nabire, Papua Tengah",
    title: "Inovasi Cloud & AI SaaS dari Tanah Papua untuk Indonesia",
    description:
      "SaCMS membuktikan bahwa teknologi Headless CMS enterprise, arsitektur multi-tenant, dan integrasi AI MCP berstandar global dapat lahir dan berkembang dari Papua Tengah untuk memberdayakan ekosistem digital nasional.",
  },
  cta_banner: {
    title: "Siap Membangun Website & Backend CMS Lebih Cepat?",
    description:
      "Mulai gratis hari ini. Rancang skema data secara visual atau lewat AI IDE, pilih template siap pakai, dan publikasikan ke domain Anda sendiri dalam hitungan menit.",
    button_primary_text: "Coba Gratis Sekarang",
    button_secondary_text: "Lihat Paket & Harga",
  },
  about: {
    title: "Build smarter. Manage easier. Scale faster.",
    description:
      "<p><strong>SaCMS (Smart Content Management System)</strong> adalah platform Headless CMS multi-tenant modern berbasis Next.js dan PostgreSQL 17 yang dirancang untuk menjembatani kecepatan developer dengan kemudahan tim konten.</p><p>Berangkat dari tantangan nyata agensi, startup, dan instansi yang sering terjebak biaya server terpisah dan integrasi yang rumit, SaCMS menghadirkan satu platform terpadu: mulai dari Visual Schema Builder, REST &amp; Dynamic GraphQL API, integrasi MCP untuk AI IDE, manajemen Custom Domain Edge, Object Storage S3/R2/MinIO, hingga sistem billing otomatis Midtrans.</p>",
    mission:
      "Mendemokratisasi infrastruktur Headless CMS & AI-ready cloud berstandar enterprise dari Tanah Papua agar setiap pengembang, UMKM, dan instansi dapat membangun produk digital yang aman, cepat, dan mudah diskalakan.",
    founded: "2026",
    image: "",
    metric2_label: "Arsitektur",
    metric2_value: "Hybrid Multi-Tenant",
    metric3_label: "Protokol API & AI",
    metric3_value: "REST, GraphQL & MCP",
    metric4_label: "Penyimpanan",
    metric4_value: "R2 / S3 / MinIO",
  },
  whatsapp: {
    phone: "6281200000000",
    message: "Halo tim SaCMS, saya ingin berkonsultasi mengenai workspace dan paket layanan SaCMS.",
    label: "Hubungi Kami",
    is_active: true,
  },
  footer: {
    brand_name: "SaCMS",
    description:
      "Platform Headless CMS multi-tenant modern dengan Visual Schema Builder, Dynamic REST & GraphQL, MCP AI IDE Integration, Custom Domain Edge, dan Billing otomatis.",
    copyright: "© 2026 SaCMS — Smart Content Management System. Dibangun dengan dedikasi dari Nabire, Papua Tengah.",
  },
} as const

/**
 * Menghasilkan objek landing page JSON yang lengkap dan ternormalisasi untuk
 * seluruh 11 section & seluruh field di `CMS_SECTIONS`.
 * Berguna untuk memastikan hasil Export tidak pernah kehilangan field dan
 * dapat dipakai untuk melengkapi data yang masih kosong.
 */
export function buildCompleteLandingJson(
  sections: CmsSectionConfig[],
  currentData: Record<string, any>,
  options: { fillEmptyFromDefault?: boolean } = {},
): Record<string, any> {
  const defaults = DEFAULT_CMS_LANDING_JSON as Record<string, any>
  const fillEmpty = options.fillEmptyFromDefault ?? false
  const result: Record<string, any> = {}

  for (const section of sections) {
    const raw = currentData[section.key]
    const defVal = defaults[section.key]

    if (section.kind === "array") {
      const currentArr = Array.isArray(raw) ? raw : []
      const sourceArr =
        fillEmpty && currentArr.length === 0 && Array.isArray(defVal) ? defVal : currentArr

      result[section.key] = sourceArr.map((item: Record<string, any>) => {
        const normalized: Record<string, any> = {}
        for (const field of section.fields) {
          if (item && field.key in item && item[field.key] !== undefined) {
            normalized[field.key] = item[field.key]
          } else {
            normalized[field.key] = field.type === "boolean" ? false : field.type === "number" ? 0 : ""
          }
        }
        return normalized
      })
    } else {
      const currentObj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
      const defObj = defVal && typeof defVal === "object" && !Array.isArray(defVal) ? defVal : {}
      const normalized: Record<string, any> = {}

      for (const field of section.fields) {
        const existingVal = currentObj[field.key]
        const isEmpty =
          existingVal === undefined ||
          existingVal === null ||
          (typeof existingVal === "string" && existingVal.trim() === "")

        if (!isEmpty) {
          normalized[field.key] = existingVal
        } else if (fillEmpty && field.key in defObj) {
          normalized[field.key] = defObj[field.key]
        } else if (existingVal !== undefined) {
          normalized[field.key] = existingVal
        } else {
          normalized[field.key] = field.type === "boolean" ? false : field.type === "number" ? 0 : ""
        }
      }
      result[section.key] = normalized
    }
  }

  return result
}
