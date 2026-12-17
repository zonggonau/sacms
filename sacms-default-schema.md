# Skema bawaan SaCMS

Sumber: Schema Template "Default Starter Schema" (`default-starter-schema`), versi 2026-12-05T05:18:04.321Z.

Isi: 3 Single Type dan 132 Component.

## Single Type

### Pengaturan Situs (`site-settings`)

Identitas, tema, navigasi, footer, pencarian, dan metadata default situs.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Identitas dan Logo | `brand` | component |  | `brand-identity` |
| Tema Terang dan Gelap | `theme` | component |  | `theme-settings` |
| Header dan Navigasi | `header` | component |  | `site-header` |
| Footer | `footer` | component |  | `site-footer` |
| Pencarian | `search` | component |  | `search-box` |
| SEO Default | `seo` | component |  | `seo-settings` |
| URL Utama Situs | `site_url` | url |  |  |
| Pola Judul SEO (contoh %s dengan nama situs) | `seo_title_template` | text |  |  |
| Pengaturan Aksesibilitas | `accessibility` | component |  | `site-accessibility` |
| Pemberitahuan cookie | `cookie-notice` | component |  | `cookie-notice-copy` |

### Beranda (`homepage`)

Konten beranda, bagian yang dapat disusun, dan metadata khusus beranda.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Konten Beranda | `page_sections` | component |  | `page-sections` |
| SEO Beranda | `seo` | component |  | `seo-settings` |

### Pengaturan Aplikasi (`app-settings`)

Pengaturan aplikasi Android (dan seluler lain) yang memakai konten workspace yang sama dengan situs. Kosongkan bagian yang tidak dipakai; tema dan identitas yang kosong mengikuti Pengaturan Situs.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Identitas aplikasi | `identity` | component |  | `app-identity` |
| Layar pembuka | `splash` | component |  | `app-splash` |
| Tema aplikasi (kosong = ikut Pengaturan Situs) | `theme` | component |  | `theme-settings` |
| Mode konten | `content_mode` | select |  | pilihan: `native`, `webview`, `hybrid` |
| URL awal WebView | `web_start_url` | url |  |  |
| Aktifkan login member di aplikasi | `enable_auth` | boolean |  |  |
| Navigasi | `navigation` | component |  | `app-navigation` |
| Versi & pembaruan | `version_policy` | component |  | `app-version-policy` |
| Tautan toko aplikasi | `store_links` | component |  | daftar `app-store-link` |
| Push notification | `push` | component |  | `app-push-notifications` |
| Deep link | `deep_links` | component |  | `app-deep-links` |
| Onboarding | `onboarding` | component |  | `app-onboarding` |
| Pengumuman dalam aplikasi | `announcement` | component |  | `announcement-bar` |
| Mode pemeliharaan | `maintenance` | component |  | `app-maintenance` |
| Fitur aplikasi | `feature_flags` | component |  | daftar `app-feature-flag` |
| Legal & dukungan | `legal` | component |  | `app-legal` |

## Component

### Identitas Situs (`brand-identity`)

Nama merek, tagline, logo terang dan gelap, favicon, serta lebar logo dalam piksel.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama situs | `site_name` | text | Ya |  |
| Tagline | `tagline` | text |  |  |
| Logo untuk latar terang | `logo_light` | media |  |  |
| Logo untuk latar gelap | `logo_dark` | media |  |  |
| Favicon | `favicon` | media |  |  |
| Lebar logo dalam piksel | `logo_width` | number |  |  |
| Alamat beranda | `home_href` | text |  |  |
| Nama Brand | `brand_name` | text |  |  |
| Teks Alternatif Logo | `logo_alt` | text |  |  |
| Lebar Logo Seluler (px) | `mobile_logo_width` | number |  |  |
| Ikon Apple Touch | `apple_touch_icon` | media |  |  |
| Tampilkan nama di samping logo | `show_brand_name` | boolean |  |  |

### Pengaturan SEO (`seo-settings`)

Metadata pencarian dan berbagi, URL kanonis, serta opsi mengeluarkan halaman dari indeks.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Metadata SEO | `metadata` | seo |  |  |
| URL kanonis | `canonical_url` | url |  |  |
| Judul Pratinjau Media Sosial | `social_title` | text |  |  |
| Deskripsi Pratinjau Media Sosial | `social_description` | textarea |  |  |
| Teks Alternatif Gambar Media Sosial | `social_image_alt` | text |  |  |

### Kotak Pencarian (`search-box`)

Label, placeholder, tujuan formulir, dan nama parameter pencarian untuk frontend.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label pencarian | `label` | text | Ya |  |
| Placeholder | `placeholder` | text |  |  |
| Rute hasil pencarian | `action_path` | text | Ya |  |
| Nama parameter kata kunci | `query_param` | text |  |  |
| Label Tombol Cari | `submit_label` | text |  |  |
| Judul Halaman Hasil | `results_heading` | text |  |  |
| Pesan Saat Hasil Kosong | `empty_message` | textarea |  |  |

### Palet Tema (`theme-palette`)

Token warna dasar untuk mode terang atau gelap. Buat satu entri per mode pada schema situs.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Latar | `background` | color |  |  |
| Teks | `foreground` | color |  |  |
| Utama | `primary` | color |  |  |
| Teks pada warna utama | `primary_foreground` | color |  |  |
| Latar lembut | `muted` | color |  |  |
| Teks sekunder | `muted_foreground` | color |  |  |
| Garis batas | `border` | color |  |  |
| Permukaan Kartu | `card` | color |  |  |
| Teks pada Kartu | `card_foreground` | color |  |  |
| Warna Aksen | `accent` | color |  |  |
| Teks di atas Aksen | `accent_foreground` | color |  |  |
| Indikator Fokus | `ring` | color |  |  |
| Sekunder | `secondary` | color |  |  |
| Teks di atas warna sekunder | `secondary_foreground` | color |  |  |
| Permukaan dropdown | `popover` | color |  |  |
| Teks dropdown | `popover_foreground` | color |  |  |
| Batas input | `input` | color |  |  |
| Warna kesalahan | `destructive` | color |  |  |
| Teks pada warna kesalahan | `destructive_foreground` | color |  |  |
| Latar Berhasil | `success` | color |  |  |
| Teks Berhasil | `success_foreground` | color |  |  |
| Latar Peringatan | `warning` | color |  |  |
| Teks Peringatan | `warning_foreground` | color |  |  |
| Latar Informasi | `info` | color |  |  |
| Teks Informasi | `info_foreground` | color |  |  |

### Informasi Kontak (`contact-info`)

Kontak yang ditampilkan untuk kantor, bisnis, atau komunitas.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama kantor atau unit | `name` | text |  |  |
| Email | `email` | email |  |  |
| Telepon | `phone` | phone |  |  |
| WhatsApp | `whatsapp` | phone |  |  |
| Alamat lengkap | `address` | textarea |  |  |

### Tautan Media Sosial (`social-link`)

Profil atau kanal sosial yang dapat digunakan di header, footer, dan halaman kontak.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama platform | `platform` | text | Ya |  |
| URL profil | `profile_url` | url | Ya |  |
| Ikon | `icon` | icon |  |  |
| Label aksesibilitas | `label` | text |  |  |

### Tautan (`link-item`)

Tautan berlabel untuk halaman internal (/path), anchor (#bagian), kontak, atau URL eksternal.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label | `label` | text | Ya |  |
| Tujuan tautan | `href` | text | Ya |  |
| Buka di tab baru | `new_tab` | boolean |  |  |
| Ikon | `icon` | icon |  |  |

### Bagian Teks Kaya (`richtext-section`)

Isi editorial fleksibel untuk halaman profil, kebijakan, dan artikel.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `heading` | text |  |  |
| Isi | `body` | richText | Ya |  |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Gambar dan Keterangan (`image-item`)

Gambar dengan teks alternatif, caption, dan kredit sumber.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Gambar | `image` | media | Ya |  |
| Teks alternatif | `alt` | text |  |  |
| Keterangan | `caption` | textarea |  |  |
| Kredit | `credit` | text |  |  |
| Gambar Hanya Dekoratif | `is_decorative` | boolean |  |  |
| Posisi fokus gambar | `object_position` | select |  | pilihan: `center`, `top`, `bottom`, `left`, `right` |

### Judul Bagian (`section-heading`)

Judul, label pendek, dan pengantar untuk sebuah bagian halaman.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label pendek | `eyebrow` | text |  |  |
| Judul | `heading` | text | Ya |  |
| Pengantar | `description` | textarea |  |  |

### Item Dokumen (`document-item`)

Dokumen unduhan dengan nama, deskripsi, dan tanggal penerbitan opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul dokumen | `title` | text | Ya |  |
| Deskripsi | `description` | textarea |  |  |
| Berkas | `file` | file | Ya |  |
| Tanggal terbit | `published_on` | date |  |  |
| Label format atau ukuran | `file_label` | text |  |  |

### Pertanyaan dan Jawaban (`faq-item`)

Satu pertanyaan dengan jawaban yang mendukung format teks kaya.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Pertanyaan | `question` | text | Ya |  |
| Jawaban | `answer` | richText | Ya |  |

### Jam Operasional Harian (`opening-hours-item`)

Jadwal harian dengan jam buka, tutup, dan pengecualian yang dapat ditulis.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Hari | `day` | select | Ya | pilihan: `mon`, `tue`, `wed`, `thu`, `fri`, `sat`, `sun` |
| Jam buka | `opens_at` | time |  |  |
| Jam tutup | `closes_at` | time |  |  |
| Tutup | `closed` | boolean |  |  |
| Catatan jadwal | `note` | text |  |  |

### Pengaturan Tema (`theme-settings`)

Palet terang dan gelap, mode awal, font tema, dan radius komponen.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Palet terang | `light_palette` | component |  | `theme-palette` |
| Palet gelap | `dark_palette` | component |  | `theme-palette` |
| Mode awal | `default_mode` | select |  | pilihan: `system`, `light`, `dark` |
| Nama font | `font_family` | text |  |  |
| Radius dalam piksel | `radius` | number |  |  |
| Nama Font Judul | `heading_font_family` | text |  |  |
| Ukuran Font Dasar (px) | `base_font_size` | number |  |  |
| Lebar Maksimum Konten (px) | `content_max_width` | number |  |  |
| Tipografi | `typography` | component |  | `starter-typography` |
| Tata letak | `layout` | component |  | `starter-layout` |
| Gaya kartu | `card_style` | component |  | `starter-card-style` |
| Gaya tombol | `button_style` | component |  | `starter-button-style` |
| Gaya input | `input_style` | component |  | `starter-input-style` |
| Gaya gambar | `media_style` | component |  | `starter-media-style` |
| Animasi | `motion` | component |  | `starter-motion` |
| Garis dan fokus | `border_style` | component |  | `starter-border-style` |

### Item Menu (`menu-item`)

Menu satu tingkat anak untuk navigasi utama, dropdown, atau sidebar.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label menu | `label` | text | Ya |  |
| Tujuan tautan | `href` | text |  |  |
| Ikon | `icon` | icon |  |  |
| Buka di tab baru | `new_tab` | boolean |  |  |
| Submenu | `children` | component |  | daftar `link-item` |

### Bilah Pengumuman (`announcement-bar`)

Pesan di atas header, dengan tautan dan periode tayang opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Pesan | `message` | text | Ya |  |
| Tautan pengumuman | `link` | component |  | `link-item` |
| Mulai tayang | `starts_at` | datetime |  |  |
| Akhir tayang | `ends_at` | datetime |  |  |
| Dapat ditutup | `dismissible` | boolean |  |  |

### Kolom Footer (`footer-column`)

Judul dan daftar tautan untuk satu kolom navigasi footer.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul kolom | `title` | text | Ya |  |
| Daftar tautan | `links` | component | Ya | daftar `link-item` |

### Bagian Newsletter (`newsletter-section`)

Teks, label, kebijakan privasi, dan umpan balik untuk formulir newsletter yang terhubung ke backend workspace.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `heading` | text | Ya |  |
| Deskripsi | `description` | textarea |  |  |
| Label email | `email_label` | text | Ya |  |
| Label tombol | `button_label` | text | Ya |  |
| Pesan setelah terdaftar | `success_message` | text |  |  |
| Tautan kebijakan privasi | `privacy_link` | component |  | `link-item` |

### Pembuka Halaman (`page-intro`)

Judul dan pengantar halaman internal, dengan gambar sampul opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul halaman | `heading` | text | Ya |  |
| Pengantar | `description` | textarea |  |  |
| Gambar sampul | `image` | component |  | `image-item` |

### Hero Halaman (`hero-section`)

Bagian pembuka dengan judul, pengantar, media, posisi teks, dan dua tombol tindakan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label pendek | `eyebrow` | text |  |  |
| Judul | `heading` | text | Ya |  |
| Deskripsi | `description` | textarea |  |  |
| Gambar utama | `visual` | component |  | `image-item` |
| Tombol utama | `primary_action` | button |  |  |
| Tombol kedua | `secondary_action` | button |  |  |
| Posisi teks | `alignment` | select |  | pilihan: `left`, `center`, `right` |
| Pengaturan section | `settings` | component |  | `section-settings` |
| Tampilan hero | `variant` | select |  | pilihan: `split`, `background`, `text` |

### Bagian Teks dan Media (`text-media-section`)

Teks panjang dengan foto di kiri atau kanan dan tombol opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `heading` | text | Ya |  |
| Isi | `body` | richText | Ya |  |
| Gambar | `visual` | component | Ya | `image-item` |
| Posisi gambar | `media_position` | select |  | pilihan: `left`, `right` |
| Tombol | `action` | button |  |  |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Galeri Foto (`gallery-section`)

Kumpulan foto dengan teks alternatif, caption, dan kredit per gambar.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar foto | `photos` | component | Ya | daftar `image-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |
| Kolom desktop | `columns_desktop` | select |  | pilihan: `1`, `2`, `3`, `4` |
| Kolom seluler | `columns_mobile` | select |  | pilihan: `1`, `2` |

### Bagian Unduhan (`downloads-section`)

Daftar dokumen untuk formulir, laporan, pedoman, atau brosur.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar dokumen | `documents` | component | Ya | daftar `document-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Bagian FAQ (`faq-section`)

Kumpulan pertanyaan umum yang dapat dirender sebagai accordion atau daftar.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Pertanyaan dan jawaban | `items` | component | Ya | daftar `faq-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Banner Ajakan Bertindak (`cta-banner`)

Judul, pesan, dan tombol untuk aksi seperti pendaftaran, pemesanan, atau konsultasi.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `heading` | text | Ya |  |
| Pesan | `body` | textarea |  |  |
| Tombol utama | `primary_action` | button | Ya |  |
| Tombol kedua | `secondary_action` | button |  |  |
| Gambar pendamping | `image` | component |  | `image-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Item Fitur (`feature-item`)

Judul, uraian, ikon, dan tautan untuk fitur produk atau keunggulan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `title` | text | Ya |  |
| Uraian | `description` | textarea | Ya |  |
| Ikon | `icon` | icon |  |  |
| Tautan | `link` | component |  | `link-item` |

### Item Statistik (`stat-item`)

Satu metrik, dengan nilai berbentuk teks agar bisa menampilkan format seperti 99,9% atau 1,2 juta.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nilai tampil | `value` | text | Ya |  |
| Nama metrik | `label` | text | Ya |  |
| Keterangan | `description` | textarea |  |  |
| Sumber data | `source` | component |  | `link-item` |

### Kartu Konten Kurasi (`content-card`)

Kartu berisi judul, ringkasan, gambar, dan tautan yang disusun manual.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `title` | text | Ya |  |
| Ringkasan | `summary` | textarea |  |  |
| Gambar | `image` | component |  | `image-item` |
| Label pendek | `label` | text |  |  |
| Tautan | `link` | component | Ya | `link-item` |

### Kartu Lokasi (`location-card`)

Alamat, koordinat, kontak, petunjuk arah, dan jam operasional untuk cabang atau kantor.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama lokasi | `name` | text | Ya |  |
| Alamat | `address` | textarea | Ya |  |
| Koordinat | `point` | location |  |  |
| Tautan petunjuk arah | `directions` | url |  |  |
| Kontak | `contact` | component |  | `contact-info` |
| Jam operasional | `hours` | component |  | daftar `opening-hours-item` |

### Kartu Layanan (`service-item`)

Ringkasan layanan bisnis atau publik, dengan ikon, status, dan tautan detail.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama layanan | `title` | text | Ya |  |
| Ringkasan | `summary` | textarea | Ya |  |
| Ikon | `icon` | icon |  |  |
| Label ketersediaan | `status_label` | text |  |  |
| Tautan detail | `link` | component | Ya | `link-item` |

### Header Situs (`site-header`)

Navigasi, tombol, dan pengumuman header. Identitas merek dikelola pada Pengaturan Situs.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Menu utama | `menu` | component |  | daftar `menu-item` |
| Menu khusus seluler | `mobile_menu` | component |  | daftar `menu-item` |
| Tombol utama | `action` | button |  |  |
| Pengumuman | `announcement` | component |  | `announcement-bar` |
| Header melekat | `sticky` | boolean |  |  |
| Tampilkan pencarian | `show_search` | boolean |  |  |
| Label Buka Menu Seluler | `mobile_menu_open_label` | text |  |  |
| Label Tutup Menu Seluler | `mobile_menu_close_label` | text |  |  |
| Tampilkan Pemilih Tema | `show_theme_switcher` | boolean |  |  |
| Susunan | `layout` | select |  | pilihan: `classic`, `centered` |
| Tinggi desktop (px) | `desktop_height` | number |  |  |
| Tinggi seluler (px) | `mobile_height` | number |  |  |
| Latar | `surface` | select |  | pilihan: `solid`, `transparent` |
| Padding horizontal (px) | `padding_inline` | number |  |  |
| Padding vertikal (px) | `padding_block` | number |  |  |
| Tampilkan garis pemisah | `show_divider` | boolean |  |  |
| Mega menu | `mega_menu` | component |  | daftar `mega-menu-group` |

### Footer Situs (`site-footer`)

Kolom navigasi, kontak, media sosial, dan tautan legal. Identitas merek dikelola pada Pengaturan Situs.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Deskripsi singkat | `description` | textarea |  |  |
| Kolom navigasi | `columns` | component |  | daftar `footer-column` |
| Informasi kontak | `contact` | component |  | `contact-info` |
| Media sosial | `social_links` | component |  | daftar `social-link` |
| Tautan legal | `legal_links` | component |  | daftar `link-item` |
| Teks hak cipta | `copyright` | text |  |  |
| Teks newsletter | `newsletter` | component |  | `newsletter-section` |
| Tampilkan Tombol Kembali ke Atas | `show_back_to_top` | boolean |  |  |
| Label Tombol Kembali ke Atas | `back_to_top_label` | text |  |  |
| Susunan | `layout` | select |  | pilihan: `columns`, `stacked` |
| Lebar | `width` | select |  | pilihan: `content`, `full` |
| Latar | `surface` | select |  | pilihan: `default`, `muted`, `accent` |
| Padding horizontal (px) | `padding_inline` | number |  |  |
| Padding vertikal (px) | `padding_block` | number |  |  |
| Tampilkan garis pemisah | `show_divider` | boolean |  |  |
| Tautan utilitas | `utility_links` | component |  | `utility-links` |

### Kisi Fitur (`feature-grid`)

Kumpulan fitur atau manfaat untuk landing page dan halaman produk.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar fitur | `items` | component | Ya | daftar `feature-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |
| Kolom desktop | `columns_desktop` | select |  | pilihan: `1`, `2`, `3`, `4` |
| Kolom seluler | `columns_mobile` | select |  | pilihan: `1`, `2` |
| Tampilan kartu | `card_variant` | select |  | pilihan: `solid`, `outline`, `elevated` |

### Bagian Statistik (`stats-section`)

Rangkaian metrik dan informasi periode yang memberi konteks pada angka.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Periode data | `period` | text |  |  |
| Daftar statistik | `items` | component | Ya | daftar `stat-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Kisi Konten Kurasi (`content-card-grid`)

Kumpulan kartu kurasi manual untuk menyorot halaman, artikel, atau sumber daya.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Kartu pilihan | `items` | component | Ya | daftar `content-card` |
| Pengaturan section | `settings` | component |  | `section-settings` |
| Kolom desktop | `columns_desktop` | select |  | pilihan: `1`, `2`, `3`, `4` |
| Kolom seluler | `columns_mobile` | select |  | pilihan: `1`, `2` |
| Tampilan kartu | `card_variant` | select |  | pilihan: `solid`, `outline`, `elevated` |

### Bagian Kontak dan Lokasi (`contact-section`)

Informasi beberapa lokasi dan CTA untuk menghubungi organisasi.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar lokasi | `locations` | component | Ya | daftar `location-card` |
| Tombol kontak | `action` | button |  |  |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Bagian Layanan (`services-section`)

Kumpulan kartu layanan yang dikurasi editor.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar layanan | `items` | component | Ya | daftar `service-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |
| Kolom desktop | `columns_desktop` | select |  | pilihan: `1`, `2`, `3`, `4` |
| Kolom seluler | `columns_mobile` | select |  | pilihan: `1`, `2` |
| Tampilan kartu | `card_variant` | select |  | pilihan: `solid`, `outline`, `elevated` |

### Bagian Halaman Fleksibel (`page-sections`)

Pembuka opsional dan blok konten terurut. Gunakan satu judul utama dari pembuka atau Hero.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Pembuka halaman | `intro` | component |  | `page-intro` |
| Blok halaman | `sections` | repeater |  | boleh berisi: `hero-section`, `richtext-section`, `text-media-section`, `feature-grid`, `stats-section`, `gallery-section`, `downloads-section`, `faq-section`, `content-card-grid`, `cta-banner`, `contact-section`, `services-section`, `testimonials-section`, `logo-cloud`, `steps-section`, `pricing-section`, `starter-latest-posts`, `hero-carousel`, `video-section`, `related-content`, `timeline-section`, `quote-block`, `callout`, `data-table`, `tabs-section`, `section-divider`, `quick-links`, `table-of-contents`, `promotion-banner`, `team-section`, `portfolio-section`, `reviews-section`, `map-section`, `events-section`, `article-grid`, `product-grid`, `directory-section`, `document-library`, `cafe-menu-section`, `form-section`, `newsletter-section`, `search-box` |

### Sumber Artikel (`article-source`)

Nama sumber, judul referensi, tautan, dan tanggal akses.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama sumber | `name` | text | Ya |  |
| Judul rujukan | `reference_title` | text |  |  |
| URL rujukan | `url` | url |  |  |
| Tanggal akses | `accessed_on` | date |  |  |

### Koreksi Artikel (`article-correction`)

Catatan koreksi beserta waktu perubahan yang ditampilkan bersama artikel.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Tanggal koreksi | `corrected_at` | datetime | Ya |  |
| Isi koreksi | `message` | richText | Ya |  |

### Catatan Editorial Artikel (`article-notes`)

Sumber rujukan, catatan koreksi, dan informasi tambahan di akhir artikel. Untuk Content Type artikel atau berita: pasang sebagai field Component tunggal (mis. slug notes); tampil di akhir halaman detail.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Daftar sumber | `sources` | component |  | daftar `article-source` |
| Daftar koreksi | `corrections` | component |  | daftar `article-correction` |
| Catatan redaksi | `editor_note` | richText |  |  |

### Pilihan Bahasa (`language-option`)

Label bahasa, kode locale, dan tautan ke versi bahasa yang tersedia.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama bahasa | `label` | text | Ya |  |
| Kode locale | `locale` | text | Ya |  |
| Tujuan versi bahasa | `href` | text | Ya |  |

### Pemilih Bahasa (`language-switcher`)

Daftar versi bahasa yang dapat ditampilkan jika website memiliki rute terjemahan. Untuk site-settings: tambahkan field Component tunggal dengan slug language_switcher bila situs punya versi bahasa lain; header starter menampilkannya.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label kontrol | `label` | text |  |  |
| Bahasa tersedia | `options` | component | Ya | daftar `language-option` |

### Aksesibilitas Situs (`site-accessibility`)

Label untuk navigasi keyboard, pergantian tema, dan tautan yang membuka tab baru.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label Lewati ke Konten Utama | `skip_to_content_label` | text |  |  |
| Label Navigasi Utama | `primary_navigation_label` | text |  |  |
| Label Navigasi Footer | `footer_navigation_label` | text |  |  |
| Label Ganti Tema | `theme_switcher_label` | text |  |  |
| Keterangan Tautan Membuka Tab Baru | `new_tab_hint` | text |  |  |

### Daftar Post Beranda (`starter-latest-posts`)

Blok opsional untuk workspace dengan koleksi posts. Render hanya jika koleksi tersedia dan berisi artikel terbit. enabled=false menyembunyikan blok.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Tampilkan Daftar Post | `enabled` | boolean |  |  |
| Judul Bagian | `heading` | text |  |  |
| Pengantar | `description` | textarea |  |  |
| Sumber Post | `source` | select |  | pilihan: `latest`, `featured` |
| Jumlah Maksimum Post | `limit` | number |  |  |
| Tautan Semua Post | `all_posts` | component |  | `link-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Bagian Testimoni (`testimonials-section`)

Kumpulan testimoni pilihan untuk landing page, profil perusahaan, atau halaman layanan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar testimoni | `items` | component | Ya | daftar `testimonial-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |
| Kolom desktop | `columns_desktop` | select |  | pilihan: `1`, `2`, `3`, `4` |
| Kolom seluler | `columns_mobile` | select |  | pilihan: `1`, `2` |
| Tampilan kartu | `card_variant` | select |  | pilihan: `solid`, `outline`, `elevated` |

### Item Testimoni (`testimonial-item`)

Kutipan pelanggan dengan nama, peran, organisasi, dan foto yang telah diizinkan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Kutipan | `quote` | textarea | Ya |  |
| Nama | `name` | text | Ya |  |
| Jabatan atau peran | `role` | text |  |  |
| Organisasi | `organization` | text |  |  |
| Foto | `portrait` | component |  | `image-item` |

### Bagian Langkah Proses (`steps-section`)

Urutan petunjuk untuk onboarding, permohonan, atau prosedur layanan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar langkah | `items` | component | Ya | daftar `step-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Langkah Proses (`step-item`)

Petunjuk untuk satu langkah dengan urutan mengikuti susunan daftar.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama langkah | `title` | text | Ya |  |
| Petunjuk | `instructions` | richText | Ya |  |
| Ikon | `icon` | icon |  |  |
| Tautan | `link` | component |  | `link-item` |

### Bagian Harga (`pricing-section`)

Kumpulan paket yang dapat dibaca berdampingan dengan catatan harga opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar paket | `plans` | component | Ya | daftar `pricing-plan` |
| Catatan harga | `note` | textarea |  |  |
| Pengaturan section | `settings` | component |  | `section-settings` |
| Kolom desktop | `columns_desktop` | select |  | pilihan: `1`, `2`, `3`, `4` |
| Kolom seluler | `columns_mobile` | select |  | pilihan: `1`, `2` |
| Tampilan kartu | `card_variant` | select |  | pilihan: `solid`, `outline`, `elevated` |

### Paket Harga (`pricing-plan`)

Harga tampilan, periode, fitur, dan tombol paket. Harga tampilan mendukung berbagai mata uang atau label seperti Hubungi kami.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama paket | `name` | text | Ya |  |
| Harga tampilan | `price_label` | text | Ya |  |
| Periode penagihan | `billing_period` | text |  |  |
| Deskripsi | `description` | textarea |  |  |
| Paket unggulan | `featured` | boolean |  |  |
| Rincian fitur | `features` | component |  | daftar `pricing-feature` |
| Tombol paket | `action` | button |  |  |

### Fitur Paket (`pricing-feature`)

Satu kemampuan paket beserta status ketersediaan dan keterangan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama fitur | `label` | text | Ya |  |
| Termasuk dalam paket | `included` | boolean |  |  |
| Keterangan | `note` | text |  |  |

### Galeri Logo Mitra (`logo-cloud`)

Kumpulan logo untuk mitra, klien, sponsor, atau organisasi pendukung.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar logo | `items` | component | Ya | daftar `logo-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |
| Kolom desktop | `columns_desktop` | select |  | pilihan: `1`, `2`, `3`, `4` |
| Kolom seluler | `columns_mobile` | select |  | pilihan: `1`, `2` |

### Logo Mitra (`logo-item`)

Logo organisasi dengan nama, versi untuk latar gelap, dan URL opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama organisasi | `name` | text | Ya |  |
| Logo | `logo` | media | Ya |  |
| Logo untuk latar gelap | `dark_logo` | media |  |  |
| URL website | `website` | url |  |  |

### Tipografi (`starter-typography`)

Nilai opsional untuk frontend. Field kosong mewarisi tampilan template.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Skala judul | `heading_scale` | select |  | pilihan: `sm`, `md`, `lg` |
| Ketebalan judul | `heading_weight` | select |  | pilihan: `500`, `600`, `700`, `800` |
| Tinggi baris isi (rasio) | `body_line_height` | number |  |  |
| Ukuran teks kecil (px) | `small_font_size` | number |  |  |
| Bobot teks isi | `body_weight` | select |  | pilihan: `300`, `400`, `500`, `600` |
| Tinggi baris judul (rasio) | `heading_line_height` | number |  |  |
| Jarak huruf judul (em) | `heading_letter_spacing` | number |  |  |
| Skala judul mobile | `mobile_heading_scale` | select |  | pilihan: `sm`, `md`, `lg` |

### Tata letak (`starter-layout`)

Nilai opsional untuk frontend. Field kosong mewarisi tampilan template.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Padding horizontal desktop (px) | `desktop_gutter` | number |  |  |
| Padding horizontal seluler (px) | `mobile_gutter` | number |  |  |
| Jarak antarblok (px) | `block_gap` | number |  |  |
| Jarak vertikal section (px) | `section_spacing` | number |  |  |
| Lebar maksimum kolom baca (ch) | `reading_max_width` | number |  |  |
| Jarak antar kolom (px) | `grid_column_gap` | number |  |  |
| Jarak antar baris (px) | `grid_row_gap` | number |  |  |

### Gaya kartu (`starter-card-style`)

Nilai opsional untuk frontend. Field kosong mewarisi tampilan template.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Tampilan | `variant` | select |  | pilihan: `solid`, `outline`, `elevated` |
| Radius sudut (px) | `radius` | number |  |  |
| Padding (px) | `padding` | number |  |  |
| Ketebalan garis (px) | `border_width` | number |  |  |
| Bayangan | `shadow` | select |  | pilihan: `none`, `sm`, `md` |
| Rasio gambar | `image_ratio` | select |  | pilihan: `auto`, `square`, `landscape`, `wide` |
| Ukuran judul | `title_size` | select |  | pilihan: `sm`, `md`, `lg` |
| Ukuran deskripsi | `description_size` | select |  | pilihan: `sm`, `md`, `lg` |

### Gaya tombol (`starter-button-style`)

Nilai opsional untuk frontend. Field kosong mewarisi tampilan template.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Radius sudut (px) | `radius` | number |  |  |
| Ukuran tombol | `size` | select |  | pilihan: `sm`, `md`, `lg` |
| Ketebalan teks | `font_weight` | select |  | pilihan: `400`, `500`, `600`, `700` |
| Tampilan | `variant` | select |  | pilihan: `solid`, `outline`, `ghost` |
| Tinggi minimum (px) | `min_height` | number |  |  |
| Padding horizontal (px) | `padding_inline` | number |  |  |
| Ketebalan garis (px) | `border_width` | number |  |  |

### Gaya input (`starter-input-style`)

Nilai opsional untuk frontend. Field kosong mewarisi tampilan template.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Radius sudut (px) | `radius` | number |  |  |
| Ukuran input | `size` | select |  | pilihan: `sm`, `md`, `lg` |
| Ketebalan garis (px) | `border_width` | number |  |  |

### Gaya gambar (`starter-media-style`)

Nilai opsional untuk frontend. Field kosong mewarisi tampilan template.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Radius sudut (px) | `radius` | number |  |  |
| Penyesuaian gambar | `fit` | select |  | pilihan: `cover`, `contain` |

### Animasi (`starter-motion`)

Nilai opsional untuk frontend. Field kosong mewarisi tampilan template.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Animasi | `preset` | select |  | pilihan: `none`, `subtle` |

### Pengaturan section (`section-settings`)

Section tampil kecuali enabled bernilai false. Field kosong mengikuti tema.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Tampilkan section | `enabled` | boolean |  |  |
| ID tautan bagian | `anchor_id` | text |  |  |
| Latar | `surface` | select |  | pilihan: `default`, `muted`, `card`, `accent` |
| Lebar | `width` | select |  | pilihan: `content`, `narrow`, `wide`, `full` |
| Jarak atas | `spacing_top` | select |  | pilihan: `none`, `sm`, `md`, `lg` |
| Jarak bawah | `spacing_bottom` | select |  | pilihan: `none`, `sm`, `md`, `lg` |

### Garis dan fokus (`starter-border-style`)

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Ketebalan garis (px) | `width` | number |  |  |
| Gaya garis | `style` | select |  | pilihan: `solid`, `dashed`, `dotted` |
| Ketebalan indikator fokus (px) | `focus_ring_width` | number |  |  |
| Jarak indikator fokus (px) | `focus_ring_offset` | number |  |  |

### Teks Pemberitahuan Cookie (`cookie-notice-copy`)

Konten banner dan label kontrol yang dipakai integrasi persetujuan cookie frontend.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul pemberitahuan | `title` | text | Ya |  |
| Isi pemberitahuan | `body` | richText | Ya |  |
| Label terima semua | `accept_label` | text | Ya |  |
| Label tolak opsional | `reject_label` | text | Ya |  |
| Label pengaturan | `preferences_label` | text |  |  |
| Tautan kebijakan | `policy_link` | component |  | `link-item` |

### Grup mega menu (`mega-menu-group`)

Kelompok tautan untuk navigasi portal.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul grup | `heading` | text |  |  |
| Tautan | `links` | component |  | daftar `link-item` |

### Tautan Utilitas (`utility-links`)

Kelompok tautan legal, aksesibilitas, peta situs, atau bantuan untuk bagian bawah situs.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label navigasi | `label` | text |  |  |
| Daftar tautan | `items` | component | Ya | daftar `link-item` |

### Sumber koleksi (`collection-feed`)

Konfigurasi opsional untuk renderer. Gunakan koleksi terbit dalam workspace aktif, petakan slug field, dan batasi jumlah hasil.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Sumber | `mode` | select |  | pilihan: `manual`, `collection` |
| Slug koleksi | `collection_slug` | text |  |  |
| Field judul | `title_field` | text |  |  |
| Field ringkasan | `summary_field` | text |  |  |
| Field gambar | `image_field` | text |  |  |
| Field slug | `slug_field` | text |  |  |
| Field tanggal | `date_field` | text |  |  |
| Pola rute detail | `detail_path` | text |  |  |
| Field pengurutan | `sort_field` | text |  |  |
| Urutan | `sort_direction` | select |  | pilihan: `asc`, `desc` |
| Jumlah maksimum | `limit` | number |  |  |

### Pesan status section (`section-state`)

Pesan saat data kosong atau gagal dimuat.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul saat kosong | `empty_title` | text |  |  |
| Pesan saat kosong | `empty_message` | textarea |  |  |
| Pesan saat gagal | `error_message` | textarea |  |  |
| Tombol opsional | `action` | button |  |  |

### Pilihan filter (`filter-option`)

Label dan nilai pilihan filter koleksi.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label | `label` | text |  |  |
| Nilai | `value` | text |  |  |

### Kelompok filter (`filter-group`)

Field koleksi dan pilihan filter yang diizinkan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label | `label` | text |  |  |
| Field koleksi | `field_slug` | text |  |  |
| Pilihan | `options` | component |  | daftar `filter-option` |

### Pencarian dan filter (`filter-bar`)

Kontrol pencarian dan filter untuk daftar konten.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label pencarian | `search_label` | text |  |  |
| Placeholder | `placeholder` | text |  |  |
| Kelompok filter | `filters` | component |  | daftar `filter-group` |
| Label hapus filter | `reset_label` | text |  |  |

### Teks Paginasi (`pagination-labels`)

Label yang dipakai frontend untuk kontrol halaman hasil pencarian dan daftar konten.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label sebelumnya | `previous_label` | text | Ya |  |
| Label berikutnya | `next_label` | text | Ya |  |
| Label aksesibilitas | `navigation_label` | text |  |  |

### Pengaturan pagination (`pagination-settings`)

Ukuran halaman, mode navigasi dan label.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Item per halaman | `page_size` | number |  |  |
| Mode | `mode` | select |  | pilihan: `pages`, `load_more` |
| Label muat lagi | `load_more_label` | text |  |  |
| Label navigasi | `labels` | component |  | `pagination-labels` |

### Navigasi Sidebar (`sidebar-navigation`)

Menu samping untuk dokumentasi, layanan publik, atau bagian akun. Untuk Content Type pages: pasang sebagai field Component tunggal dengan slug sidebar; halaman tampil dengan menu samping bila menu terisi.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul sidebar | `heading` | text |  |  |
| Daftar menu | `menu` | component | Ya | daftar `menu-item` |

### Breadcrumb (`breadcrumb`)

Urutan tautan induk dan label halaman saat ini untuk konteks navigasi. Untuk Content Type pages: pasang sebagai field Component tunggal dengan slug breadcrumb; juga dikenali di halaman detail koleksi lain.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Halaman induk | `ancestors` | component |  | daftar `link-item` |
| Halaman aktif | `current_label` | text | Ya |  |

### Slide Hero (`hero-slide`)

Satu slide dengan gambar, judul, deskripsi, dan tombol tindakan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `heading` | text | Ya |  |
| Deskripsi | `description` | textarea |  |  |
| Gambar slide | `visual` | component | Ya | `image-item` |
| Tombol | `action` | button |  |  |

### Karusel Hero (`hero-carousel`)

Rangkaian slide hero yang dapat ditampilkan dengan kontrol navigasi.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label aksesibilitas karusel | `label` | text | Ya |  |
| Daftar slide | `slides` | component | Ya | daftar `hero-slide` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Banner Promosi (`promotion-banner`)

Materi kampanye dengan gambar, CTA, dan waktu tayang opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul promosi | `heading` | text | Ya |  |
| Deskripsi | `description` | textarea |  |  |
| Gambar | `image` | component |  | `image-item` |
| Tombol promosi | `action` | button |  |  |
| Mulai promosi | `starts_at` | datetime |  |  |
| Akhir promosi | `ends_at` | datetime |  |  |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Item Linimasa (`timeline-item`)

Tonggak, kejadian, atau perubahan dengan tanggal tampilan yang fleksibel.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Tanggal atau periode | `period` | text | Ya |  |
| Judul | `title` | text | Ya |  |
| Keterangan | `description` | textarea |  |  |
| Tautan | `link` | component |  | `link-item` |

### Bagian Linimasa (`timeline-section`)

Urutan tonggak untuk sejarah organisasi, peta jalan, atau riwayat proyek.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Peristiwa | `items` | component | Ya | daftar `timeline-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Bagian Video (`video-section`)

Video dari URL yang dapat diolah frontend, dengan poster dan transkrip opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul video | `title` | text | Ya |  |
| URL video | `video_url` | url | Ya |  |
| Gambar sampul | `poster` | component |  | `image-item` |
| Keterangan | `caption` | textarea |  |  |
| Transkrip | `transcript` | richText |  |  |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Kutipan Editorial (`quote-block`)

Kutipan dengan atribusi penulis dan sumber opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Kutipan | `quote` | textarea | Ya |  |
| Penulis atau narasumber | `author` | text |  |  |
| Peran narasumber | `role` | text |  |  |
| Tautan sumber | `source` | component |  | `link-item` |

### Kotak Informasi (`callout`)

Pesan editorial dengan tingkat penekanan, ikon, dan tautan tindakan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Tingkat pesan | `tone` | select |  | pilihan: `info`, `success`, `warning`, `important` |
| Judul | `title` | text | Ya |  |
| Isi | `body` | richText | Ya |  |
| Tombol | `action` | button |  |  |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Sel Tabel (`table-cell`)

Satu nilai tampilan untuk tabel editorial sederhana.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Isi sel | `value` | text | Ya |  |

### Baris Tabel (`table-row`)

Satu baris sel dalam urutan kolom yang sama dengan header tabel.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Sel berurutan | `cells` | component | Ya | daftar `table-cell` |

### Tabel Data Editorial (`data-table`)

Tabel sederhana dengan header, baris, dan sumber data yang dapat diedit.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `heading` | text | Ya |  |
| Judul kolom | `columns` | component | Ya | daftar `table-cell` |
| Baris data | `rows` | component | Ya | daftar `table-row` |
| Sumber | `source` | component |  | `link-item` |
| Keterangan tabel | `caption` | textarea |  |  |
| Tampilan seluler | `mobile_layout` | select |  | pilihan: `scroll`, `stacked` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Item Tab (`tab-item`)

Label dan konten sebuah tab yang dapat dihubungkan memakai key unik di dalam blok.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Key tab | `key` | text | Ya |  |
| Label tab | `label` | text | Ya |  |
| Isi tab | `body` | richText | Ya |  |

### Bagian Tab (`tabs-section`)

Sekumpulan panel tab dengan judul dan key tab aktif opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `heading` | text |  |  |
| Daftar tab | `tabs` | component | Ya | daftar `tab-item` |
| Key tab aktif awal | `initial_key` | text |  |  |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Pemisah Bagian (`section-divider`)

Kontrol editorial sederhana untuk memisahkan dua blok berdekatan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Bentuk pemisah | `variant` | select | Ya | pilihan: `line`, `space` |
| Jarak vertikal | `spacing` | select |  | pilihan: `small`, `medium`, `large` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Tautan Cepat (`quick-links`)

Kumpulan tautan prioritas untuk layanan, kategori, atau halaman populer.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `heading` | text |  |  |
| Daftar tautan | `links` | component | Ya | daftar `link-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Item Daftar Isi (`toc-item`)

Judul bagian dan anchor yang sesuai dengan ID judul di halaman.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `label` | text | Ya |  |
| Anchor termasuk tanda pagar | `anchor` | text | Ya |  |

### Daftar Isi (`table-of-contents`)

Tautan lompat ke bagian halaman untuk artikel panjang, dokumentasi, dan panduan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Label daftar isi | `heading` | text |  |  |
| Daftar bagian | `items` | component | Ya | daftar `toc-item` |

### Konten Terkait (`related-content`)

Tautan dan kartu terkait yang dikurasi editor untuk akhir artikel atau halaman detail.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `heading` | text |  |  |
| Daftar kartu terkait | `items` | component | Ya | daftar `content-card` |

### Profil Anggota Tim (`team-member`)

Nama, jabatan, foto, dan bio untuk halaman tim, pimpinan, atau kontributor.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama lengkap | `name` | text | Ya |  |
| Jabatan atau peran | `role` | text | Ya |  |
| Biografi | `bio` | richText |  |  |
| Foto profil | `portrait` | component |  | `image-item` |
| Tautan profil | `profile_link` | component |  | `link-item` |

### Bagian Tim (`team-section`)

Kumpulan profil tim, pimpinan, atau narasumber.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Anggota tim | `items` | component | Ya | daftar `team-member` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Kartu Portofolio (`portfolio-item`)

Ringkasan proyek, gambar, nama klien opsional, dan tautan studi kasus.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama proyek | `title` | text | Ya |  |
| Ringkasan | `summary` | textarea |  |  |
| Nama klien | `client` | text |  |  |
| Kategori proyek | `category` | text |  |  |
| Gambar proyek | `image` | component |  | `image-item` |
| Tautan studi kasus | `link` | component |  | `link-item` |

### Bagian Portofolio (`portfolio-section`)

Kumpulan pekerjaan atau studi kasus pilihan untuk profil organisasi.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar proyek | `items` | component | Ya | daftar `portfolio-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Ulasan Pilihan (`review-item`)

Ulasan yang dikurasi editor dengan rating 1–5, atribusi, dan sumber opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul ulasan | `title` | text |  |  |
| Isi ulasan | `body` | textarea | Ya |  |
| Nama pengulas | `reviewer` | text | Ya |  |
| Rating | `rating` | rating | Ya |  |
| Tanggal ulasan | `date` | date |  |  |
| Sumber ulasan | `source` | component |  | `link-item` |

### Bagian Ulasan (`reviews-section`)

Daftar ulasan pilihan untuk produk, layanan, atau tempat usaha.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Ulasan | `items` | component | Ya | daftar `review-item` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Kartu Agenda (`event-card`)

Ringkasan agenda, jadwal, lokasi, gambar, dan tautan detail atau registrasi.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul agenda | `title` | text | Ya |  |
| Mulai | `starts_at` | datetime | Ya |  |
| Selesai | `ends_at` | datetime |  |  |
| Lokasi atau kanal online | `venue` | text |  |  |
| Ringkasan | `description` | textarea |  |  |
| Gambar | `image` | component |  | `image-item` |
| Tombol detail atau registrasi | `action` | button |  |  |
| Zona waktu IANA | `timezone` | text |  |  |
| Jenis acara | `event_mode` | select |  | pilihan: `onsite`, `online`, `hybrid` |
| Tautan acara daring | `online_url` | url |  |  |

### Bagian Agenda (`events-section`)

Daftar agenda yang dipilih editor, dengan tautan menuju kalender lengkap.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar agenda | `events` | component |  | daftar `event-card` |
| Tautan semua agenda | `all_events` | component |  | `link-item` |
| Sumber koleksi | `feed` | component |  | `collection-feed` |
| Pesan status | `state` | component |  | `section-state` |
| Pencarian dan filter | `filters` | component |  | `filter-bar` |
| Navigasi halaman | `pagination` | component |  | `pagination-settings` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Kartu Artikel Kurasi (`article-card`)

Judul, kategori, ringkasan, gambar, dan tautan artikel pilihan editor.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul artikel | `title` | text | Ya |  |
| Kategori | `category` | text |  |  |
| Ringkasan | `summary` | textarea |  |  |
| Tanggal terbit | `published_at` | datetime |  |  |
| Gambar artikel | `image` | component |  | `image-item` |
| Tautan artikel | `link` | component | Ya | `link-item` |

### Kisi Artikel Kurasi (`article-grid`)

Daftar artikel pilihan untuk beranda redaksi atau area rekomendasi.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Artikel pilihan | `items` | component |  | daftar `article-card` |
| Tautan semua artikel | `all_articles` | component |  | `link-item` |
| Sumber koleksi | `feed` | component |  | `collection-feed` |
| Pesan status | `state` | component |  | `section-state` |
| Pencarian dan filter | `filters` | component |  | `filter-bar` |
| Navigasi halaman | `pagination` | component |  | `pagination-settings` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Atribusi Artikel (`article-byline`)

Atribusi editorial yang dapat memuat penulis, editor, serta tanggal terbit dan pembaruan. Untuk Content Type artikel atau berita: pasang sebagai field Component tunggal (mis. slug byline); halaman detail starter merendernya otomatis.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Penulis | `author` | text | Ya |  |
| Tautan penulis | `author_link` | component |  | `link-item` |
| Editor | `editor` | text |  |  |
| Waktu terbit | `published_at` | datetime |  |  |
| Waktu diperbarui | `updated_at` | datetime |  |  |

### Kartu Produk Kurasi (`product-card`)

Ringkasan produk untuk katalog manual, dengan gambar, harga tampilan, dan tautan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama produk | `name` | text | Ya |  |
| Ringkasan | `summary` | textarea |  |  |
| Foto produk | `image` | component |  | `image-item` |
| Harga tampilan | `price_label` | text |  |  |
| Label ketersediaan | `availability` | text |  |  |
| Tautan produk | `link` | component | Ya | `link-item` |

### Kisi Produk Kurasi (`product-grid`)

Kumpulan produk pilihan untuk landing page atau katalog kecil.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul bagian | `intro` | component |  | `section-heading` |
| Daftar produk | `items` | component |  | daftar `product-card` |
| Tautan katalog | `all_products` | component |  | `link-item` |
| Sumber koleksi | `feed` | component |  | `collection-feed` |
| Pesan status | `state` | component |  | `section-state` |
| Pencarian dan filter | `filters` | component |  | `filter-bar` |
| Navigasi halaman | `pagination` | component |  | `pagination-settings` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Spesifikasi Produk (`product-spec`)

Satu pasangan nama dan nilai spesifikasi, misalnya bahan, ukuran, atau berat.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama spesifikasi | `name` | text | Ya |  |
| Nilai spesifikasi | `value` | text | Ya |  |

### Detail Konten Produk (`product-details`)

Konten detail yang dapat dipasang pada collection Produk, termasuk gambar, spesifikasi, dan kebijakan. Untuk Content Type produk: pasang sebagai field Component tunggal (mis. slug details); halaman detail starter merendernya otomatis.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Ringkasan | `summary` | textarea |  |  |
| Deskripsi produk | `description` | richText |  |  |
| Foto produk | `photos` | component |  | daftar `image-item` |
| Spesifikasi | `specs` | component |  | daftar `product-spec` |
| Catatan pengiriman | `shipping_note` | richText |  |  |
| Kebijakan pengembalian | `returns_link` | component |  | `link-item` |

### Tautan Kebijakan Toko (`commerce-policy-links`)

Tautan pengiriman, pengembalian, pembayaran, dan bantuan pelanggan untuk etalase. Untuk Content Type produk: pasang sebagai field Component tunggal (mis. slug policies) di samping product-details.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Kebijakan pengiriman | `shipping` | component |  | `link-item` |
| Kebijakan pengembalian | `returns` | component |  | `link-item` |
| Informasi pembayaran | `payment` | component |  | `link-item` |
| Bantuan pelanggan | `support` | component |  | `link-item` |

### Item Menu Kafe (`cafe-menu-item`)

Nama sajian, uraian, foto, harga rupiah, dan label alergen yang dikelola editor.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama sajian | `name` | text | Ya |  |
| Deskripsi | `description` | textarea |  |  |
| Foto sajian | `image` | component |  | `image-item` |
| Harga rupiah | `price` | currency | Ya |  |
| Label diet atau alergen | `dietary_labels` | tags |  |  |
| Sedang tidak tersedia | `unavailable` | boolean |  |  |

### Kategori Menu Kafe (`cafe-menu-section`)

Kelompok item menu seperti kopi, minuman nonkopi, dan makanan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama kategori | `heading` | text | Ya |  |
| Pengantar | `description` | textarea |  |  |
| Daftar sajian | `items` | component | Ya | daftar `cafe-menu-item` |

### Persyaratan Layanan (`service-requirement`)

Persyaratan atau berkas yang perlu disiapkan pengguna sebelum mengajukan layanan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama persyaratan | `title` | text | Ya |  |
| Penjelasan | `description` | textarea |  |  |
| Wajib disiapkan | `mandatory` | boolean |  |  |
| Unduh contoh | `example` | component |  | `document-item` |

### Rincian Layanan (`service-detail`)

Syarat, prosedur, waktu penyelesaian, biaya, kontak, dan tindakan pengajuan. Untuk Content Type layanan: pasang sebagai field Component tunggal (mis. slug service); halaman detail starter merendernya otomatis.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Ringkasan layanan | `summary` | textarea | Ya |  |
| Pengguna yang memenuhi syarat | `eligibility` | richText |  |  |
| Persyaratan | `requirements` | component |  | daftar `service-requirement` |
| Prosedur | `steps` | component |  | daftar `step-item` |
| Waktu penyelesaian | `processing_time` | text |  |  |
| Biaya tampilan | `fee_label` | text |  |  |
| Kontak layanan | `contact` | component |  | `contact-info` |
| Tombol pengajuan | `action` | button |  |  |

### Teks Formulir Kontak (`contact-form-copy`)

Konten, label field, pesan umpan balik, dan tautan privasi untuk formulir kontak frontend.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `heading` | text | Ya |  |
| Pengantar | `description` | textarea |  |  |
| Label nama | `name_label` | text | Ya |  |
| Label email | `email_label` | text | Ya |  |
| Label pesan | `message_label` | text | Ya |  |
| Label kirim | `submit_label` | text | Ya |  |
| Pesan berhasil | `success_message` | text |  |  |
| Pesan gagal | `error_message` | text |  |  |
| Kebijakan privasi | `privacy_link` | component |  | `link-item` |

### Formulir workspace (`form-section`)

Referensi ke formulir yang disediakan backend workspace. Renderer mengaktifkan pengiriman hanya bila tujuan tersedia.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul dan pengantar | `intro` | component |  | `section-heading` |
| ID formulir workspace | `form_key` | text |  |  |
| Label dan pesan | `copy` | component |  | `contact-form-copy` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Peta lokasi (`map-section`)

Peta lokasi dengan alternatif daftar alamat dan tautan petunjuk arah.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul dan pengantar | `intro` | component |  | `section-heading` |
| Lokasi | `locations` | component |  | daftar `location-card` |
| Tinggi peta (px) | `height` | number |  |  |
| Tampilkan daftar lokasi | `show_list` | boolean |  |  |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Direktori (`directory-section`)

Direktori organisasi, kantor, sekolah atau usaha.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul dan pengantar | `intro` | component |  | `section-heading` |
| Entri pilihan | `items` | component |  | daftar `content-card` |
| Tampilan | `layout` | select |  | pilihan: `list`, `grid` |
| Sumber koleksi | `feed` | component |  | `collection-feed` |
| Pesan status | `state` | component |  | `section-state` |
| Pencarian dan filter | `filters` | component |  | `filter-bar` |
| Navigasi halaman | `pagination` | component |  | `pagination-settings` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Pustaka dokumen (`document-library`)

Arsip dokumen manual atau berbasis koleksi dengan pencarian dan filter.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul dan pengantar | `intro` | component |  | `section-heading` |
| Dokumen pilihan | `documents` | component |  | daftar `document-item` |
| Sumber koleksi | `feed` | component |  | `collection-feed` |
| Pesan status | `state` | component |  | `section-state` |
| Pencarian dan filter | `filters` | component |  | `filter-bar` |
| Navigasi halaman | `pagination` | component |  | `pagination-settings` |
| Pengaturan section | `settings` | component |  | `section-settings` |

### Identitas Aplikasi (`app-identity`)

Nama, package name, ikon launcher, ikon adaptif, ikon notifikasi, orientasi dan status bar aplikasi Android.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Nama aplikasi | `app_name` | text | Ya |  |
| Nama pendek (di bawah ikon) | `short_name` | text |  |  |
| Deskripsi singkat | `description` | textarea |  |  |
| Package name (mis. com.namaanda.app) | `package_name` | text |  |  |
| Ikon aplikasi (512x512 PNG) | `app_icon` | media |  |  |
| Ikon adaptif: lapisan depan | `adaptive_icon_foreground` | media |  |  |
| Ikon adaptif: warna latar | `adaptive_icon_background` | color |  |  |
| Ikon monokrom (Android 13+) | `monochrome_icon` | media |  |  |
| Ikon notifikasi (putih transparan) | `notification_icon` | media |  |  |
| Warna aksen notifikasi | `notification_color` | color |  |  |
| Orientasi layar | `orientation` | select |  | pilihan: `auto`, `portrait`, `landscape` |
| Gaya status bar | `status_bar_style` | select |  | pilihan: `auto`, `light`, `dark` |

### Layar Pembuka (`app-splash`)

Gambar dan warna latar splash screen untuk mode terang dan gelap.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Gambar splash | `image` | media |  |  |
| Gambar splash mode gelap | `dark_image` | media |  |  |
| Warna latar | `background_color` | color |  |  |
| Warna latar mode gelap | `dark_background_color` | color |  |  |
| Durasi minimum (ms) | `min_duration_ms` | number |  |  |

### Versi & Pembaruan (`app-version-policy`)

Versi terbaru, versi minimum yang masih didukung, dan pesan pembaruan wajib atau opsional.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Versi terbaru (versionName, mis. 1.4.0) | `latest_version_name` | text |  |  |
| Kode versi terbaru (versionCode) | `latest_version_code` | number |  |  |
| Kode versi minimum yang didukung | `min_supported_version_code` | number |  |  |
| Mode pembaruan | `update_mode` | select |  | pilihan: `none`, `flexible`, `immediate` |
| Judul pesan pembaruan | `update_title` | text |  |  |
| Isi pesan pembaruan | `update_message` | textarea |  |  |
| Label tombol perbarui | `update_button_label` | text |  |  |
| Label tombol nanti | `later_button_label` | text |  |  |
| Catatan rilis | `release_notes` | markdown |  |  |

### Tautan Toko Aplikasi (`app-store-link`)

Satu tautan unduhan aplikasi: Google Play, AppGallery, Galaxy Store, APK langsung atau App Store.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Toko | `store` | select | Ya | pilihan: `google_play`, `app_gallery`, `galaxy_store`, `apk`, `app_store` |
| URL | `url` | url | Ya |  |
| Label | `label` | text |  |  |
| Gambar badge | `badge` | media |  |  |

### Tab Navigasi Aplikasi (`app-tab-item`)

Satu tab di bottom navigation: label, ikon, dan layar tujuan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Kunci tab (unik) | `key` | text | Ya |  |
| Label | `label` | text | Ya |  |
| Ikon | `icon` | icon |  |  |
| Jenis tujuan | `target_type` | select | Ya | pilihan: `home`, `collection`, `page`, `search`, `account`, `url` |
| Tujuan (slug koleksi, slug halaman, atau URL) | `target` | text |  |  |
| Hanya untuk member yang login | `requires_login` | boolean |  |  |

### Navigasi Aplikasi (`app-navigation`)

Bottom tabs, menu samping (drawer), dan tab awal aplikasi.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Bottom tabs (maks. 5) | `bottom_tabs` | component |  | daftar `app-tab-item` |
| Menu samping (drawer) | `drawer_menu` | component |  | daftar `menu-item` |
| Kunci tab awal | `initial_tab_key` | text |  |  |
| Tampilkan label tab | `show_tab_labels` | boolean |  |  |
| Tampilkan tombol pencarian di app bar | `show_search` | boolean |  |  |

### Topik Notifikasi (`app-push-topic`)

Satu topik/kanal push notification yang bisa diikuti pengguna.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Kunci topik | `key` | text | Ya |  |
| Label | `label` | text | Ya |  |
| Deskripsi | `description` | textarea |  |  |
| Aktif secara bawaan | `default_on` | boolean |  |  |

### Push Notification (`app-push-notifications`)

Penyedia push, kanal Android bawaan, topik, dan teks permintaan izin notifikasi. Tanpa server key atau token rahasia.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Aktifkan push notification | `enabled` | boolean |  |  |
| Penyedia | `provider` | select |  | pilihan: `fcm`, `onesignal`, `expo` |
| ID aplikasi publik penyedia (bukan server key) | `provider_app_id` | text |  |  |
| ID kanal Android bawaan | `default_channel_id` | text |  |  |
| Nama kanal Android bawaan | `default_channel_name` | text |  |  |
| Topik | `topics` | component |  | daftar `app-push-topic` |
| Judul permintaan izin | `permission_title` | text |  |  |
| Pesan permintaan izin | `permission_message` | textarea |  |  |
| Label tombol izinkan | `allow_label` | text |  |  |
| Label tombol nanti | `deny_label` | text |  |  |

### Deep Link & App Links (`app-deep-links`)

Skema URL kustom dan Android App Links (domain situs, prefix path, sidik jari SHA-256 untuk assetlinks.json).

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Skema kustom (mis. namaapp) | `scheme` | text |  |  |
| Domain App Links (mis. www.namaanda.id) | `web_host` | text |  |  |
| Prefix path yang dibuka di aplikasi | `path_prefixes` | tags |  |  |
| Sidik jari SHA-256 sertifikat penandatangan | `sha256_fingerprints` | tags |  |  |

### Slide Onboarding (`app-onboarding-slide`)

Satu slide pengenalan aplikasi.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Judul | `title` | text | Ya |  |
| Deskripsi | `description` | textarea |  |  |
| Gambar | `visual` | component |  | `image-item` |

### Onboarding (`app-onboarding`)

Slide pengenalan saat aplikasi pertama kali dibuka.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Aktifkan onboarding | `enabled` | boolean |  |  |
| Slide | `slides` | component |  | daftar `app-onboarding-slide` |
| Label tombol lewati | `skip_label` | text |  |  |
| Label tombol lanjut | `next_label` | text |  |  |
| Label tombol selesai | `done_label` | text |  |  |

### Mode Pemeliharaan (`app-maintenance`)

Mengunci aplikasi dengan pesan pemeliharaan selama rentang waktu tertentu.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Aktifkan mode pemeliharaan | `enabled` | boolean |  |  |
| Judul | `title` | text |  |  |
| Pesan | `message` | textarea |  |  |
| Mulai | `starts_at` | datetime |  |  |
| Selesai | `ends_at` | datetime |  |  |
| Tautan bantuan | `help_link` | component |  | `link-item` |

### Fitur Aplikasi (`app-feature-flag`)

Saklar satu fitur aplikasi tanpa rilis ulang, bisa dibatasi dari versi tertentu.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| Kunci fitur | `key` | text | Ya |  |
| Aktif | `enabled` | boolean |  |  |
| Keterangan | `description` | textarea |  |  |
| Mulai dari kode versi | `min_version_code` | number |  |  |

### Tautan Legal & Dukungan (`app-legal`)

Kebijakan privasi, syarat layanan, penghapusan akun (wajib Google Play bila ada akun), dan kontak dukungan.

| Field | Slug | Tipe | Wajib | Keterangan |
|---|---|---|---|---|
| URL kebijakan privasi | `privacy_policy_url` | url |  |  |
| URL syarat dan ketentuan | `terms_url` | url |  |  |
| URL permintaan hapus akun | `account_deletion_url` | url |  |  |
| Email dukungan | `support_email` | email |  |  |
| URL pusat bantuan | `support_url` | url |  |  |
