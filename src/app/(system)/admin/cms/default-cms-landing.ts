import type { CmsSectionConfig } from "./cms-section-config"

/**
 * Default copy for every section of the public site, edited at /admin/cms.
 * Used for the fields an admin left empty.
 *
 * Writing rules (from the anti-slop filter): say what the product does in
 * plain Indonesian, name the thing instead of praising it, no em dashes, no
 * numbers or claims that the code cannot back up, no sample testimonials.
 * When a feature is removed from the product, remove it here too.
 */
export const DEFAULT_CMS_LANDING_JSON = {
  hero: {
    headline: "CMS untuk mengelola banyak website klien dari satu akun",
    subheadline:
      "Setiap klien mendapat workspace sendiri. Tim konten mengisi lewat dashboard, website mengambil isinya lewat REST atau GraphQL, dan AI agent Anda bisa ikut bekerja lewat MCP.",
    cta_primary: "Buat akun gratis",
    cta_secondary: "Baca dokumentasi",
  },
  templates_intro: {
    title: "Website yang bisa langsung Anda pakai",
    description:
      "Buka demonya, lalu terapkan ke workspace Anda. Tipe konten dan halamannya ikut terpasang, tinggal Anda ganti isinya.",
  },
  ai_agent_frontend: {
    title: "Bangun frontend dengan AI agent yang sudah Anda pakai",
    description:
      "SaCMS punya server MCP. Setelah Anda memberi izin, AI agent bisa membaca skema, menulis konten, menjalankan pratinjau, dan menerbitkan website. Framework dan tampilannya Anda yang menentukan.",
  },
  tech_intro: {
    title: "Yang Anda dapat di setiap workspace",
    description: "Bagian dasar yang biasanya dibuat ulang untuk setiap klien baru.",
    cta_label: "Lihat semua fitur",
  },
  fitur_header: {
    title: "Fitur SaCMS",
    description:
      "Apa yang bisa dikerjakan tim konten, developer, dan AI agent Anda di dalam satu workspace.",
  },
  harga_header: {
    title: "Harga",
    description:
      "Mulai dari paket gratis. Naik paket saat entri konten, anggota tim, atau permintaan API Anda sudah melewati batasnya.",
  },
  tentang_header: {
    title: "Dibuat di Nabire, Papua Tengah",
    description:
      "SaCMS adalah headless CMS yang dirancang dan dikembangkan oleh tim di Nabire untuk agensi, media, sekolah, dan instansi di Indonesia.",
  },
  features: [
    {
      icon: "Layers",
      title: "Satu workspace untuk setiap klien",
      description:
        "Konten, media, anggota tim, dan kunci API setiap klien terpisah. Anda berpindah antar klien dari dashboard yang sama, tanpa memasang server baru.",
      tag: "Workspace",
      is_main: true,
    },
    {
      icon: "Database",
      title: "Tipe konten sesuai kebutuhan",
      description:
        "Buat tipe konten, halaman tunggal, dan komponen dari dashboard. REST dan GraphQL langsung mengikuti skema yang Anda buat.",
      tag: "API",
      is_main: true,
    },
    {
      icon: "Bot",
      title: "Server MCP untuk AI agent",
      description:
        "Hubungkan Claude, Antigravity, VS Code, Cursor, atau Dyad. Agent hanya bisa menyentuh workspace dan izin yang Anda berikan.",
      tag: "AI",
      is_main: true,
    },
    {
      icon: "ShieldCheck",
      title: "Persetujuan sebelum terbit",
      description:
        "Konten berjalan dari draf, ditinjau, disetujui, lalu terbit atau dijadwalkan. Peran menentukan siapa boleh melakukan apa, dan setiap perubahan tercatat.",
      tag: "Tim",
      is_main: true,
    },
    {
      icon: "PenLine",
      title: "Bantuan AI saat menulis",
      description:
        "Minta AI mengisi field yang masih kosong, menyusun skema dari dokumen Word, Excel, atau PDF, atau menerjemahkan isi halaman. Anda tetap memeriksa hasilnya sebelum terbit.",
      tag: "AI",
      is_main: false,
    },
    {
      icon: "Languages",
      title: "Bahasa Indonesia, Inggris, dan bahasa daerah",
      description:
        "Satu entri bisa punya beberapa versi bahasa, termasuk satu slot untuk bahasa daerah yang Anda beri nama sendiri.",
      tag: "Bahasa",
      is_main: false,
    },
    {
      icon: "Globe",
      title: "Domain klien sendiri",
      description:
        "Pasang domain utama atau subdomain. Dashboard menampilkan record DNS yang harus dibuat, lalu sertifikat HTTPS terbit otomatis.",
      tag: "Domain",
      is_main: false,
    },
    {
      icon: "Users",
      title: "Login untuk pengunjung website",
      description:
        "Tambahkan pendaftaran dan login anggota di website klien, lengkap dengan peran dan izin per tipe konten.",
      tag: "Member",
      is_main: false,
    },
    {
      icon: "CreditCard",
      title: "Pembayaran lokal",
      description:
        "Langganan, tambahan storage, dan AI credits dibayar lewat Midtrans: QRIS, Virtual Account, e-wallet, atau kartu kredit.",
      tag: "Tagihan",
      is_main: false,
    },
  ],
  workflows: [
    {
      step: "1",
      title: "Buat workspace",
      description: "Satu workspace untuk satu website. Mulai kosong, atau pilih template yang sudah berisi skema.",
    },
    {
      step: "2",
      title: "Susun skema dan isi konten",
      description: "Tentukan tipe konten, undang tim, lalu isi. AI bisa membantu mengisi draf pertama.",
    },
    {
      step: "3",
      title: "Bangun website",
      description: "Ambil konten lewat API dengan framework pilihan Anda, atau minta AI agent membangunnya lewat MCP.",
    },
    {
      step: "4",
      title: "Terbitkan dan pasang domain",
      description: "Terbitkan ke SaCMS Cloud Hosting atau server Anda sendiri, lalu hubungkan domain klien.",
    },
  ],
  faqs: [
    {
      question: "Apa bedanya dengan memasang Strapi sendiri?",
      answer:
        "Strapi dipasang dan dirawat di server Anda, biasanya satu instalasi untuk satu proyek. Di SaCMS Anda membuat workspace baru untuk setiap klien di akun yang sama, dan kami yang merawat server, database, serta pembaruannya.",
    },
    {
      question: "Bagaimana AI agent terhubung ke SaCMS?",
      answer:
        "Salin alamat MCP dari menu Developer di workspace, tempel di Claude, Cursor, VS Code, atau agent lain, lalu setujui izinnya. Agent hanya bisa bekerja di workspace itu, sesuai izin yang Anda berikan.",
    },
    {
      question: "Apakah frontend harus memakai Next.js?",
      answer:
        "Tidak. Konten diambil lewat REST atau GraphQL, jadi framework apa pun bisa dipakai, termasuk HTML biasa dan aplikasi mobile. Tersedia juga paket @sacms/sdk untuk proyek JavaScript.",
    },
    {
      question: "Bagaimana kuota AI dan pembayarannya?",
      answer:
        "Fitur AI di dashboard memakai AI credits. Kalau habis, Anda bisa membeli tambahan, dan credits dikembalikan bila prosesnya gagal. Pembayaran lewat Midtrans: QRIS, Virtual Account, e-wallet, dan kartu kredit.",
    },
    {
      question: "Apakah data klien saya tercampur dengan data orang lain?",
      answer:
        "Tidak. Setiap permintaan dibatasi ke workspace pemiliknya. Kalau Anda butuh database terpisah, Lisensi Enterprise menyediakan satu database PostgreSQL khusus untuk semua workspace di akun Anda.",
    },
    {
      question: "Bisa pakai domain sendiri?",
      answer:
        "Bisa, baik domain utama maupun subdomain. Dashboard menampilkan record DNS yang perlu dibuat, dan HTTPS aktif otomatis setelah domain terverifikasi. Lihat daftar paket untuk mengetahui paket yang mencakup domain sendiri.",
    },
  ],
  owners: [
    {
      name: "Tim Inti SaCMS",
      role: "Nabire, Papua Tengah",
      bio: "Merancang, membangun, dan merawat SaCMS setiap hari.",
      avatar_url: "",
      linkedin: "",
    },
  ],
  // Only real customer quotes, entered at /admin/cms. The section hides when empty.
  testimonials: [],
  sectors: [
    {
      label: "Agensi dan software house",
      desc: "Satu akun untuk banyak klien, dengan logo agensi Anda di dashboard.",
    },
    {
      label: "Pemerintah daerah",
      desc: "Pengumuman, layanan, dan dokumen publik, dengan persetujuan sebelum terbit.",
    },
    {
      label: "Media dan penerbit",
      desc: "Penulis, editor, dan jadwal terbit dalam satu alur kerja redaksi.",
    },
    {
      label: "Sekolah dan kampus",
      desc: "Setiap unit mengelola halamannya sendiri lewat peran dan izin.",
    },
    {
      label: "Toko dan UMKM",
      desc: "Katalog produk yang bisa diperbarui sendiri tanpa memanggil developer.",
    },
    {
      label: "Pariwisata",
      desc: "Informasi destinasi dalam Bahasa Indonesia, Inggris, dan bahasa daerah.",
    },
  ],
  local_pride: {
    badge: "Dibangun di Nabire, Papua Tengah",
    title: "Kenali tim di balik SaCMS",
    description:
      "SaCMS dirancang dan dikembangkan di Nabire, Papua Tengah, untuk dipakai di seluruh Indonesia.",
  },
  cta_banner: {
    title: "Coba dengan satu website dulu",
    description:
      "Paket gratis cukup untuk mencoba satu website dari awal sampai tampil. Anda bisa naik paket kapan saja.",
    button_primary_text: "Buat akun gratis",
    button_secondary_text: "Baca dokumentasi",
  },
  about: {
    title: "Kenapa kami membuat SaCMS",
    description:
      "<p>Agensi kecil sering memasang satu CMS di satu server untuk setiap klien. Semakin banyak klien, semakin banyak server yang harus diperbarui, dicadangkan, dan dibayar.</p><p>SaCMS menyatukan semuanya dalam satu akun. Setiap klien punya workspace sendiri, sedangkan server, database, dan pembaruan kami yang urus. Developer tetap bebas memilih framework untuk website-nya.</p>",
    mission:
      "Kami ingin tim di daerah mana pun bisa membangun dan mengelola website dengan alat yang sama baiknya, tanpa harus pindah ke kota besar.",
    founded: "2026",
    image: "",
    metric2_label: "Berbasis di",
    metric2_value: "Nabire, Papua Tengah",
    metric3_label: "Cara mengambil konten",
    metric3_value: "REST, GraphQL, MCP",
    metric4_label: "Penyimpanan media",
    metric4_value: "Kompatibel S3",
  },
  whatsapp: {
    phone: "6282199220551",
    message: "Halo tim SaCMS, saya ingin bertanya tentang SaCMS.",
    label: "Hubungi Kami",
    is_active: true,
  },
  footer: {
    brand_name: "SaCMS",
    description: "Headless CMS untuk mengelola banyak website dari satu akun. Dibuat di Nabire, Papua Tengah.",
    copyright: "Hak cipta dilindungi.",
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
