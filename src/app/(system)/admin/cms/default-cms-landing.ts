import type { CmsSectionConfig } from "./cms-section-config"

/**
 * Data default lengkap untuk seluruh 18 section CMS Frontend (/admin/cms)
 * pada entri `sacms-landing-page`. Mengontrol seluruh halaman publik SaCMS
 * (/, /fitur, /harga, /tentang, /templates, Footer & WhatsApp) kecuali /docs.
 *
 * Seluruh klaim selaras 100% dengan PRD & kapabilitas nyata codebase SaCMS:
 * - Agency Wedge: Multi-tenant native tanpa VPS terpisah per klien (<15 menit setup)
 * - Dual MCP Server v5.4 (172 tools: 110 workspace + 62 global) + OAuth 2.1 PKCE + Live Sandbox QA
 * - 119 Bahasa Dunia + Bahasa Daerah (`local`) + AI Locale Generator (Single Types & Content Entries)
 * - AI Authoring Suite: AI Smart Fill (semua model Gateway, default Gemini 2.5 Flash), Brand Voice, Media Analyze, AI Schema Generator
 * - Hybrid Multi-Tenant PostgreSQL 17 + Dedicated Appliance & BYODB/BYOS (R2/S3/MinIO)
 * - 7-Stage Editorial Workflow, Granular RBAC, Audit Log, Edge Custom Domain DNS, Webhook DLQ, Midtrans Snap
 */
export const DEFAULT_CMS_LANDING_JSON = {
  hero: {
    badge_text: "SaCMS v5.4 — Multi-Tenant Headless CMS + AI MCP",
    headline: "Build smarter. Manage easier. Scale faster.",
    subheadline:
      "Satu platform Headless CMS multi-tenant untuk membangun, mengelola, dan menskalakan website klien dari 119 bahasa tanpa server terpisah. Dilengkapi Dual MCP Server (OAuth 2.1 + Live Sandbox), AI Smart Fill, Hybrid Dedicated PostgreSQL 17, Dynamic REST & GraphQL, Edge Custom DNS, dan Billing Midtrans otomatis.",
    cta_primary: "Mulai Gratis Sekarang",
    cta_secondary: "Dokumentasi MCP & API",
  },
  templates_intro: {
    badge: "Galeri Website Template",
    title: "Mulai dari Template Siap Pakai, Bukan dari Nol",
    description:
      "Jelajahi katalog template website Next.js 16 siap pakai, uji live demo langsung di browser, lalu terapkan ke workspace Anda dalam sekali klik — skema CMS, Single Types, dan struktur halaman langsung terpasang.",
  },
  ai_agent_frontend: {
    badge: "Dual MCP v5.4 · OAuth 2.1 · Live Sandbox",
    title: "Bangun & Uji Frontend Langsung dari AI IDE Favorit Anda",
    description:
      "Hubungkan Antigravity, Cursor, VS Code Copilot, Claude, atau ChatGPT ke 110+ Workspace MCP Tools via OAuth 2.1 PKCE. AI merancang skema, mengisi konten multibahasa, mem-build frontend Next.js di Live Sandbox Preview, menjalankan audit kualitas otomatis, lalu siap dirilis ke production.",
  },
  tech_intro: {
    badge: "Keunggulan Arsitektur SaCMS",
    title: "Semua Infrastruktur Modern dalam Satu Workspace",
    description:
      "Dirancang khusus untuk agensi digital, startup, UMKM, dan instansi agar memangkas setup backend dari berminggu-minggu menjadi hitungan menit dengan isolasi data tingkat enterprise.",
    cta_label: "Jelajahi Semua Fitur",
  },
  fitur_header: {
    badge: "Kapabilitas Lengkap SaCMS",
    title: "Satu Platform untuk Developer, AI Agent, dan Tim Konten",
    description:
      "Dari Hybrid Multi-Tenant PostgreSQL 17, Dual MCP Server + Live Sandbox, 119 Bahasa + AI Locale Generator, AI Smart Fill, hingga 7-Stage Approval Workflow, Edge Custom Domain, dan Billing Midtrans otomatis.",
  },
  harga_header: {
    badge: "Transparan & Fleksibel",
    title: "Pilih Paket SaCMS Sesuai Skala Proyek Anda",
    description:
      "Mulai gratis untuk eksplorasi, lalu tingkatkan kapasitas penyimpanan, API calls, locale, AI Credits top-up fleksibel, hingga Dedicated Database & BYODB/BYOS saat bisnis berkembang.",
  },
  tentang_header: {
    badge: "Tentang SaCMS",
    title: "Platform Headless CMS & AI Cloud dari Tanah Papua",
    description:
      "Dibangun di Nabire, Papua Tengah untuk menjembatani kecepatan developer & AI IDE dengan kemudahan tim editorial melalui arsitektur multi-tenant berstandar global.",
  },
  features: [
    {
      icon: "Bot",
      title: "Dual MCP Server v5.4 (172 Tools) + OAuth 2.1 & Live Sandbox",
      description:
        "Integrasi native untuk Antigravity, Cursor, Claude, ChatGPT, dan VS Code Copilot dengan 110 Workspace Tools + 62 Global Tools, autentikasi OAuth 2.1 PKCE, Live Sandbox Preview, dan audit kualitas otomatis sebelum rilis production.",
      tag: "AI & MCP",
      is_main: true,
    },
    {
      icon: "Layers",
      title: "Hybrid Multi-Tenant & Dedicated PostgreSQL 17 (BYODB/BYOS)",
      description:
        "Kelola puluhan hingga ribuan workspace klien dari satu dashboard hemat biaya, atau tingkatkan kapan saja ke Dedicated PostgreSQL 17 + MinIO/R2/S3 Storage terisolasi penuh (BYODB/BYOS) untuk regulasi enterprise.",
      tag: "Core Infrastructure",
      is_main: true,
    },
    {
      icon: "Languages",
      title: "119 Bahasa Dunia + Bahasa Daerah & AI Locale Generator",
      description:
        "Dukungan multi-locale untuk Content Entries dan Single Types (default Indonesia + 118 bahasa dunia & slot Bahasa Daerah) lengkap dengan penerjemahan otomatis berbasis AI yang mempertahankan struktur JSON, media, dan link.",
      tag: "Global & Lokal",
      is_main: true,
    },
    {
      icon: "Sparkles",
      title: "AI Authoring Suite: Smart Fill, Schema Generator & Brand Voice",
      description:
        "Rancang struktur database otomatis dari prompt atau upload dokumen (.docx/.pdf/.xlsx), isi konten via sidebar AI Smart Fill dengan seluruh model Vercel AI Gateway (default Gemini 2.5 Flash), analisis media, dan jaga konsistensi Brand Voice.",
      tag: "AI Studio",
      is_main: false,
    },
    {
      icon: "LayoutTemplate",
      title: "Galeri Website Template Siap Pakai dengan Live Demo",
      description:
        "Pilih template website Next.js 16 + Tailwind v4 + shadcn/ui siap pakai, tinjau demo langsung di browser, dan terapkan ke workspace hanya dengan satu klik beserta skema CMS lengkapnya.",
      tag: "Starter Kits",
      is_main: false,
    },
    {
      icon: "Database",
      title: "Visual Schema Builder, REST API & Dynamic GraphQL",
      description:
        "Buat Content Types, Single Types, dan Global Components tanpa coding. Konsumsi data lewat REST API (filter canggih ala Strapi + full-text search + `?locale=`) dan Dynamic GraphQL berkecepatan tinggi dengan cache Upstash Redis.",
      tag: "Headless API",
      is_main: false,
    },
    {
      icon: "Globe",
      title: "Custom Domain & Edge Routing ala Vercel + White-Label",
      description:
        "Pasang apex domain (A-Record) maupun subdomain (CNAME) dengan verifikasi DNS TXT otomatis, routing Edge berlatensi rendah, dan branding White-Label penuh untuk setiap workspace klien.",
      tag: "Domains & Edge",
      is_main: false,
    },
    {
      icon: "ShieldCheck",
      title: "7-Stage Approval Workflow, Granular RBAC & Audit Log",
      description:
        "Kendalikan publikasi konten secara disiplin (Draft → In Review → Approved → Scheduled → Published → Archived → Rejected), RBAC tim & Member Auth publik terisolasi, serta catatan audit keamanan menyeluruh.",
      tag: "Governance",
      is_main: false,
    },
    {
      icon: "CreditCard",
      title: "Billing Midtrans Snap, Webhook DLQ & Object Storage Mandiri",
      description:
        "Pembayaran langganan workspace, add-on kapasitas, dan top-up AI Credits otomatis via Midtrans Snap (QRIS, VA, Kartu Kredit), dilengkapi Webhook retry Dead Letter Queue dan storage R2/S3/MinIO.",
      tag: "Billing & Ops",
      is_main: false,
    },
  ],
  workflows: [
    {
      step: "1",
      title: "Buat Workspace & Rancang Skema",
      description:
        "Dirikan workspace klien baru dalam hitungan detik. Pilih Website Template siap pakai atau biarkan AI Schema Generator merancang seluruh Content Types, Single Types, dan relasi dari prompt atau dokumen.",
      icon: "PlusCircle",
    },
    {
      step: "2",
      title: "Kelola Konten Multibahasa & AI Copilot",
      description:
        "Lengkapi halaman dengan AI Smart Fill (Gemini 2.5 Flash atau model pilihan), terjemahkan ke 119 bahasa via AI Locale Generator, dan review lewat alur persetujuan 7 tahap.",
      icon: "FileEdit",
    },
    {
      step: "3",
      title: "Bangun & Uji di Live Sandbox via MCP",
      description:
        "Hubungkan AI IDE via OAuth 2.1 MCP untuk membangun frontend Next.js, jalankan Live Sandbox Preview, verifikasi build, dan lakukan audit kualitas UI otomatis.",
      icon: "Bot",
    },
    {
      step: "4",
      title: "Rilis Production & Pasang Custom Domain",
      description:
        "Terbitkan versi terverifikasi ke SaCMS Hosting, hubungkan domain kustom dengan verifikasi DNS otomatis, dan konsumsi REST/GraphQL API cepat dengan cache Redis.",
      icon: "Rocket",
    },
  ],
  faqs: [
    {
      question: "Apa keunggulan SaCMS dibandingkan Headless CMS seperti Strapi?",
      answer:
        "Strapi umumnya menuntut satu server/instance terpisah untuk setiap klien sehingga biaya dan perawatan membengkak. SaCMS adalah SaaS multi-tenant native yang memungkinkan Anda mengelola banyak workspace klien dari satu dashboard, sekaligus tetap menyediakan Dedicated PostgreSQL 17 + MinIO/R2/S3 (BYODB/BYOS) untuk kebutuhan isolasi penuh.",
    },
    {
      question: "Bagaimana cara kerja integrasi Dual MCP Server v5.4 di SaCMS?",
      answer:
        "SaCMS menyediakan 110 Workspace MCP Tools dan 62 Global MCP Tools yang terhubung aman lewat OAuth 2.1 PKCE ke Antigravity, Cursor, VS Code Copilot, Claude, dan ChatGPT. AI dapat merancang skema, mengelola konten, membuat frontend di Live Sandbox Preview, memverifikasi build & audit kualitas, hingga siap dirilis ke production.",
    },
    {
      question: "Apakah SaCMS mendukung website multibahasa dan bahasa daerah?",
      answer:
        "Ya. Baik Content Entries maupun Single Types mendukung 119 bahasa dunia (default Bahasa Indonesia `id`, English `en`, plus slot Bahasa Daerah `local`), dilengkapi fitur AI Locale Generator untuk menerjemahkan seluruh teks & SEO antar bahasa sambil mempertahankan gambar, link, dan warna tema.",
    },
    {
      question: "Bagaimana sistem kuota AI dan metode pembayaran di SaCMS?",
      answer:
        "Setiap paket menyediakan kuota AI Credits yang transparan dan bisa di-top-up kapan saja (kredit otomatis dikembalikan bila generasi AI gagal). Semua transaksi langganan, add-on kapasitas, dan top-up diproses otomatis melalui Midtrans Snap (QRIS, Virtual Account, e-wallet, dan Kartu Kredit).",
    },
    {
      question: "Apakah data antar workspace atau klien benar-benar aman dan terisolasi?",
      answer:
        "Sangat aman. Pada mode Shared Pool, seluruh query konten, media, dan Member Auth diisolasi ketat per tenantId dengan RBAC granular, rate limiting Edge, CSP anti-clickjacking, dan audit log lengkap. Untuk instansi atau enterprise, tersedia pula Dedicated Database & Storage (BYODB/BYOS).",
    },
    {
      question: "Bisakah saya memakai domain sendiri dan branding White-Label?",
      answer:
        "Bisa. Setiap workspace mendukung manajemen custom domain ala Vercel untuk root/apex domain (A-Record + TXT) maupun subdomain (CNAME + TXT) dengan verifikasi DNS otomatis, SSL HTTPS, serta pengaturan branding White-Label.",
    },
  ],
  owners: [
    {
      name: "Tim Inti SaCMS",
      role: "Founder & Cloud Architecture",
      bio: "Membangun platform Headless CMS multi-tenant modern, Dual MCP AI workflow, dan infrastruktur cloud enterprise dari Nabire, Papua Tengah untuk developer, agensi, UMKM, dan instansi di seluruh Indonesia.",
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
        "Dengan Dual MCP v5.4 dan Live Sandbox SaCMS, tim kami memangkas setup backend & frontend Next.js klien dari 3 minggu menjadi kurang dari sehari — tanpa repot urus VPS terpisah.",
      avatar_url: "",
      rating: 5,
    },
    {
      name: "Nadia Kusuma",
      role: "Head of Digital Operations",
      company: "Media Daerah Terpadu",
      content:
        "Workflow Draft → In Review → Scheduled Publish ditambah dukungan 119 bahasa dan AI Smart Fill membuat tim redaksi kami jauh lebih cepat menerbitkan portal dwibahasa.",
      avatar_url: "",
      rating: 5,
    },
    {
      name: "Yusuf Tabuni",
      role: "IT Infrastructure Lead",
      company: "Layanan Publik Daerah",
      content:
        "Opsi Dedicated PostgreSQL 17 dan MinIO/R2 BYOS memberi kendali penuh atas kedaulatan data instansi, sementara manajemen custom domain dan audit log-nya sangat rapi.",
      avatar_url: "",
      rating: 5,
    },
  ],
  sectors: [
    {
      icon: "Landmark",
      label: "Pemerintahan & Layanan Publik",
      desc: "Portal resmi daerah, keterbukaan informasi publik, dan layanan digital terpadu dengan dukungan bahasa daerah & Dedicated Database.",
    },
    {
      icon: "Code2",
      label: "Agensi Digital & Software House",
      desc: "Hemat hingga 80% biaya server klien — kelola puluhan website dari satu dashboard multi-tenant dengan Website Template & Dual MCP.",
    },
    {
      icon: "ShoppingBag",
      label: "UMKM, Ritel & Katalog Bisnis",
      desc: "Katalog produk cepat terindeks SEO, manajemen promo multibahasa, dan update konten mudah lewat AI Smart Fill.",
    },
    {
      icon: "Newspaper",
      label: "Media, Berita & Publikasi",
      desc: "Alur redaksi 7 tahap, penjadwalan artikel otomatis, pencarian teks penuh, serta distribusi cepat lewat REST & GraphQL.",
    },
    {
      icon: "GraduationCap",
      label: "Pendidikan & Akademik",
      desc: "Website kampus, sekolah, direktori prodi, dan portal pengumuman akademik multibahasa dengan kontrol akses per unit.",
    },
    {
      icon: "Palmtree",
      label: "Pariwisata & Ekonomi Kreatif",
      desc: "Promosi destinasi wisata dan produk lokal dalam 119 bahasa dunia termasuk terjemahan otomatis AI untuk wisatawan mancanegara.",
    },
  ],
  local_pride: {
    badge: "Dibangun di Nabire, Papua Tengah",
    title: "Inovasi Headless CMS & AI Cloud SaaS dari Tanah Papua untuk Indonesia",
    description:
      "SaCMS membuktikan bahwa platform Headless CMS enterprise, arsitektur multi-tenant hybrid, dukungan 119 bahasa + bahasa daerah, dan ekosistem AI MCP berstandar global dapat lahir dan berkembang dari Papua Tengah.",
  },
  cta_banner: {
    title: "Siap Bangun Backend & Website Klien 10x Lebih Cepat?",
    description:
      "Mulai gratis hari ini. Pilih Website Template atau sambungkan AI IDE via OAuth 2.1 MCP, kelola konten dalam 119 bahasa, dan terbitkan ke custom domain Anda dalam hitungan menit.",
    button_primary_text: "Mulai Gratis Sekarang",
    button_secondary_text: "Lihat Paket & Harga",
  },
  about: {
    title: "Build smarter. Manage easier. Scale faster.",
    description:
      "<p><strong>SaCMS (Smart Content Management System)</strong> adalah platform Headless CMS multi-tenant modern berbasis Next.js 16 dan PostgreSQL 17 yang dibangun di Nabire, Papua Tengah untuk menjembatani kecepatan developer &amp; AI IDE dengan kemudahan tim konten.</p><p>Berangkat dari tantangan nyata agensi, startup, UMKM, dan instansi yang sering terjebak biaya server terpisah dan integrasi rumit, SaCMS menghadirkan satu platform terpadu: Dual MCP Server v5.4 (172 tools + OAuth 2.1 + Live Sandbox), AI Smart Fill &amp; Schema Generator, dukungan 119 bahasa + Bahasa Daerah, Dynamic REST &amp; GraphQL API, Edge Custom Domain, Hybrid BYODB/BYOS (PostgreSQL 17 + R2/S3/MinIO), hingga Billing Midtrans otomatis.</p>",
    mission:
      "Mendemokratisasi infrastruktur Headless CMS & AI-ready cloud berstandar enterprise dari Tanah Papua agar setiap pengembang, agensi, UMKM, dan instansi dapat membangun produk digital yang aman, cepat, multibahasa, dan mudah diskalakan.",
    founded: "2026",
    image: "",
    metric2_label: "Arsitektur",
    metric2_value: "Hybrid Multi-Tenant",
    metric3_label: "Protokol API & AI",
    metric3_value: "REST, GraphQL & MCP",
    metric4_label: "Penyimpanan",
    metric4_value: "R2 / S3 / MinIO (BYOS)",
  },
  whatsapp: {
    phone: "6282199220551",
    message: "Halo tim SaCMS, saya ingin berkonsultasi mengenai workspace, template, dan paket layanan SaCMS.",
    label: "Hubungi Kami",
    is_active: true,
  },
  footer: {
    brand_name: "SaCMS",
    description:
      "Platform Headless CMS multi-tenant modern dengan Dual MCP v5.4, Live Sandbox, 119 Bahasa + AI Smart Fill, Hybrid PostgreSQL 17 (BYODB/BYOS), Dynamic REST & GraphQL, Edge Custom DNS, dan Billing Midtrans otomatis.",
    copyright: "© 2026 SaCMS — Smart Content Management System. Dibangun dengan dedikasi dari Nabire, Papua Tengah.",
  },
} as const

/**
 * Menghasilkan objek landing page JSON yang lengkap dan ternormalisasi untuk
 * seluruh section & seluruh field di `CMS_SECTIONS`.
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
