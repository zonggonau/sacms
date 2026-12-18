/**
 * Used only while the database cannot be read, above all during the CI build,
 * which has no database. The plans mirror scripts/seed/seed-pricing-catalog.ts
 * so the first visitor after a deploy does not see a shorter or wrong list.
 */
export const DEFAULT_LANDING_PAGE_DATA = {
  "sacms-workspace-pricing": [
    {
      name: "SaCMS Free Forever",
      plan_slug: "free",
      price: 0,
      yearly_price: 0,
      description: "Kapasitas dasar gratis untuk belajar, eksplorasi, dan pengembangan sandbox.",
      is_popular: false,
      features: [
        "Unlimited Content Schemas & Tipe Data",
        "500 Entri Konten Dinamis",
        "1 Anggota Tim",
        "100 MB Cloud Storage",
        "1.000 API Calls / bulan",
        "REST & GraphQL API",
        "Community Support",
      ],
    },
    {
      name: "SaCMS Cloud Starter",
      plan_slug: "starter",
      price: 99000,
      yearly_price: 592000,
      description: "Jembatan untuk freelancer & UMKM yang sudah kelebihan kuota Free, belum butuh kolaborasi tim penuh.",
      is_popular: false,
      features: [
        "2.000 Entri Konten & Unlimited Schemas",
        "3 Anggota Tim",
        "1 GB Cloud Storage",
        "10.000 API Calls / bulan",
        "REST & GraphQL API",
        "Email Support",
      ],
    },
    {
      name: "SaCMS Cloud Pro",
      plan_slug: "pro",
      price: 249000,
      yearly_price: 1490000,
      description: "Untuk bisnis, media, dan startup yang mengelola konten bersama tim.",
      is_popular: true,
      features: [
        "10.000 Entri Konten & Unlimited Schemas",
        "10 Anggota Tim & Kolaborasi Multi-Role (RBAC)",
        "5 GB Cloud Storage Media Assets",
        "100.000 API Requests / bulan",
        "Hubungkan Domain Kustom Sendiri + SSL HTTPS Otomatis",
        "Prioritas Support",
      ],
    },
    {
      name: "SaCMS Cloud Business",
      plan_slug: "business",
      price: 490000,
      yearly_price: 2900000,
      description: "Untuk korporasi dan portal media dengan tim besar dan traffic tinggi.",
      is_popular: false,
      features: [
        "50.000 Entri Konten & Unlimited Schemas",
        "25 Anggota Tim & Sequential Review Workflow",
        "10 GB Cloud Storage Media Assets",
        "1.000.000 API Requests / bulan",
        "Hubungkan Domain Kustom Sendiri + SSL HTTPS Otomatis",
        "Custom SMTP Mail Transporter Sendiri",
        "Audit Log Aktivitas Lengkap",
        "Prioritas Support",
      ],
    },
  ],
  "sacms-blogs": [
    {
      slug: "arsitektur-multi-tenancy-hybrid-sacms",
      title: "Database bersama atau database sendiri: cara SaCMS memisahkan data",
      excerpt: "Kapan satu database bersama sudah cukup, dan kapan klien perlu database PostgreSQL sendiri.",
      category: "Arsitektur",
      date: "30 Agustus 2026",
      author: "Tim SaCMS",
      cover_image: "https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1200&q=80",
      is_featured: true,
      content: `
        <h2>Database bersama</h2>
        <p>Paket Free sampai Business memakai satu database PostgreSQL bersama. Setiap baris data membawa <code>tenantId</code>, dan setiap query dibatasi ke workspace yang sedang dibuka.</p>
        <h2>Database sendiri</h2>
        <p>Pemegang Lisensi Enterprise mendapat satu database PostgreSQL terpisah. Semua workspace milik akun itu disimpan di sana. Alamat API dan cara memanggilnya tetap sama.</p>
      `,
    },
    {
      slug: "panduan-custom-domain-dns-sacms",
      title: "Memasang domain sendiri di SaCMS",
      excerpt: "Record DNS apa yang perlu dibuat untuk domain utama dan subdomain.",
      category: "Tutorial",
      date: "28 Agustus 2026",
      author: "Cristoper Zonggonau",
      cover_image: "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1200&q=80",
      is_featured: false,
      content: `
        <h2>1. Tambahkan domain</h2>
        <p>Buka menu <strong>Domains</strong> di dashboard workspace, lalu masukkan domain Anda, misalnya <code>portal.perusahaan.com</code>.</p>
        <h2>2. Buat record DNS</h2>
        <p>Dashboard menampilkan nilai yang harus Anda salin: A Record untuk domain utama, CNAME untuk subdomain, dan TXT untuk verifikasi kepemilikan.</p>
        <h2>3. Tunggu verifikasi</h2>
        <p>Setelah DNS terbaca, sertifikat HTTPS diterbitkan otomatis. Lama perubahan DNS bergantung pada penyedia domain Anda.</p>
      `,
    },
    {
      slug: "integrasi-nextjs-16-graphql-mcp-ai",
      title: "Mengambil konten lewat GraphQL dan membangun frontend bersama AI agent",
      excerpt: "Skema GraphQL mengikuti tipe konten Anda, dan AI agent bisa membacanya lewat MCP.",
      category: "Tutorial",
      date: "25 Agustus 2026",
      author: "Januar Fonda",
      cover_image: "https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=1200&q=80",
      is_featured: false,
      content: `
        <h2>Skema GraphQL mengikuti tipe konten</h2>
        <p>Saat Anda menambah tipe konten atau field, skema GraphQL workspace ikut berubah. Server tidak perlu dijalankan ulang.</p>
        <h2>Menghubungkan AI agent</h2>
        <p>Lewat endpoint MCP, Claude, Cursor, atau AI agent lain bisa membaca skema, menulis draf konten, dan mengambil tipe TypeScript dari workspace yang Anda izinkan.</p>
      `,
    },
    {
      slug: "optimasi-performa-edge-cache-upstash-redis",
      title: "Cara cache API bekerja di SaCMS",
      excerpt: "Respons API disimpan sementara di Redis supaya permintaan yang sama tidak selalu membaca database.",
      category: "Arsitektur",
      date: "20 Agustus 2026",
      author: "Tim SaCMS",
      cover_image: "https://images.unsplash.com/photo-1544197150-b99a580bb7a8?auto=format&fit=crop&w=1200&q=80",
      is_featured: false,
      content: `
        <h2>Apa yang disimpan</h2>
        <p>Respons REST untuk konten publik disimpan di Redis selama lima menit. Permintaan yang sama dalam waktu itu dijawab dari cache.</p>
        <h2>Batas permintaan</h2>
        <p>Redis juga menghitung jumlah permintaan setiap workspace, supaya lonjakan di satu website tidak mengganggu website lain.</p>
      `,
    },
    {
      slug: "update-v2-white-label-billing-midtrans",
      title: "White-label dan tagihan lewat Midtrans",
      excerpt: "Agensi bisa memakai logo dan warna sendiri, dan langganan dibayar lewat QRIS atau Virtual Account.",
      category: "Update",
      date: "15 Agustus 2026",
      author: "Tim SaCMS",
      cover_image: "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=80",
      is_featured: false,
      content: `
        <h2>Logo dan warna agensi</h2>
        <p>Halaman masuk dan dashboard bisa memakai logo, favicon, dan warna agensi Anda.</p>
        <h2>Pembayaran</h2>
        <p>Langganan workspace dibayar lewat Midtrans: QRIS, Virtual Account, e-wallet, atau kartu kredit. Invoice dibuat otomatis.</p>
      `,
    },
  ],
}
