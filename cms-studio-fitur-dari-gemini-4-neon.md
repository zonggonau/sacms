Analisa Menyeluruh Fitur CMS Studio (/dashboard/ed454706faf3115b/cms/\*)

NOTE

Analisa ini menggabungkan inspeksi langsung pada skema & data workspace ed454706faf3115b ("Startup") (6 Content Types, 4 Single Types, 17 Components) serta audit kode penuh pada seluruh rute src/app/(workspace)/dashboard/[tenant]/(cms)/**, src/components/cms/**, src/components/content/\*\*, relation-labels.ts, dan content.ts.

Ringkasan Eksekutif & Kondisi Skema ed454706faf3115b

Workspace ed454706faf3115b memiliki:

6 Content Types: menu-categories, menu-items (relasi category → menu-categories), event-packages (relasi related-menu-items → menu-items), testimonials, gallery-items (relasi associated-menu-item → menu-items & associated-package → event-packages), pre-orders.
4 Single Types: site-settings, homepage (berisi 6 komponen termasuk nested hero-section → cta-button + 2 relasi featured-menus, testimonials-list), about-us (hero-section + repeater values-list berisi feature-card), contact-us.
Area Fokus Temuan Utama (Root Cause) Dampak ke Pengguna

1. Label Ganda & Membingungkan Switch renderer 36 tipe field diduplikasi di 4 file berbeda tanpa <FieldFrame> terpadu; RelationSelectField, SlugField, ComponentField, DynamicZoneField, DocumentTemplateField, & BooleanField merender header/label bertumpuk atau inkonsisten. Label ganda pada relasi/komponen/slug/dokumen, tanda wajib (\*) hilang di komponen & boolean, jargon "Dynamic Zone"/"Repeatable", dan klik label tidak memfokuskan input.
2. Relasi Tampil ID Bukan Nama Tidak ada konfigurasi displayField; RelationSelectField hanya memuat 100 entri terbaru tanpa fetch-by-ID & mencetak raw CUID di dropdown; extractEntryLabel bisa salah ambil CUID milik relasi lain; batchFetchRelationLabels query tenantDb.contentType (gagal pada BYODB/dedicated DB) & tidak rekursif ke dalam komponen; Preview/CSV/History/Kanban/Kalender belum memakai relationLabels. Dropdown select, chip multi-select, sel tabel, pratinjau, dan ekspor CSV menampilkan CUID mentah (cmxdfhzn...) alih-alih nama kategori/menu/entri target.
3. Pengaturan & Kolom Tabel (+ ID) ID: cmxdfhznd0... dipaksa tampil di bawah kolom 1 (content-entries-manager.tsx); defaultColumns asal potong fields.slice(0, 4); field showInCms: false & password bocor ke tabel; 17 tipe field tidak diformat (angka mentah, JSON mentah, [object Object], file PDF jadi kotak kosong); localStorage menyimpan kolom hantu & tidak bisa atur urutan/kolom sistem. Tabel dipenuhi ID teknis, potongan HTML/JSON mentah, dan angka tak berformat, sementara kolom penting (gambar, kategori relasi, status ketersediaan) malah tersembunyi.
4. Fitur CMS Studio Lainnya Export CSV menulis [object Object] & memotong > 2.000 baris tanpa peringatan; Import JSON membuang locale & documentId; drag Kanban ke SCHEDULED selalu gagal; Single Type terkunci hanya owner/admin; Media Dialog tanpa multi-select/folder/paginasi; belum ada halaman Pengaturan CMS Studio. Alur kerja harian editor konten terhambat di beberapa titik krusial.
5. Analisa Label Ganda & Membingungkan (Relasi, Komponen & Form Editor)
   Akar Arsitektur

Logika render 36 tipe field saat ini di-copy-paste di 4 tempat dengan perlakuan label yang saling bertabrakan:

create-entry-client.tsx
edit-entry-client.tsx
single-types/[slug]/page.tsx
component-field.tsx
Daftar Masalah Label yang Teridentifikasi
Relasi (RelationSelectField) — 2 Baris Header Terpisah + Raw Slug:
Di create-entry-client.tsx, edit-entry-client.tsx, dan single-types/[slug]/page.tsx, editor merender {renderLabelWithAI()} (baris 1: nama field), lalu relation-select-field.tsx merender baris header ke-2 (justify-end) hanya untuk badge Banyak ke Satu / Banyak ke Banyak + spinner.
Placeholder (L426) menampilkan Pilih ${label || targetLabel}... → karena label kosong, tampil slug mentah seperti "Pilih menu-categories..." alih-alih "Pilih Category...". Footer dropdown (L493) juga mencetak raw slug Koleksi Target: menu-categories.
Di dalam ComponentField (L279–287), relationType tidak diteruskan sama sekali sehingga perilaku label antara top-level dan nested component berbeda.
Komponen & Repeater (ComponentField & DynamicZoneField) — Label Bertumpuk, Kotak Ganda, & Jargon Teknis:
Contoh nyata di ed454706faf3115b (homepage → hero-section → cta-button, dan about-us → values-list → feature-card):
Di single-types/[slug]/page.tsx & nested component-field.tsx, label luar dirender lalu label={null} dikirim ke ComponentField — akibatnya badge Repeatable di L360–368 ikut hilang.
Di create/edit entry, label={field.name} dikirim ke ComponentField / DynamicZoneField tanpa prop required sehingga tanda wajib _ tidak pernah tampil dan ukuran teks berbeda (text-sm vs text-xs).
Di dalam dynamic-zone-field.tsx, setiap blok dibungkus card ber-border lalu merender <ComponentField> yang juga punya kotak border-dashed bg-muted/20 (component-field.tsx:371) → tampil kotak bersarang ganda dengan teks teknis "Tambah ke Dynamic Zone" / "Belum ada komponen".
Header item repeatable hanya menulis {definition.name} #1 (L395–397) tanpa ringkasan isi (mis. judul item), sehingga saat dilipat editor tidak tahu item mana #1 vs #2.
Label inner field (L337) memakai gaya ALL-CAPS pudar text-[11px] font-black uppercase text-muted-foreground/60 yang lebih lemah dibanding sub-label di dalam ButtonField atau SeoField (text-xs font-semibold text-foreground).
SlugField (slug-field.tsx):
Selalu merender baris header ke-2 (<span /> kosong + tombol Sinkron otomatis) tepat di bawah label editor. Di dalam ComponentField (L297–299), tipe uid keliru diarahkan ke SlugField tanpa sourceValue.
DocumentTemplateField (document-template-field.tsx):
create/edit entry merender <Label>{field.name}</Label> (tanpa _) di atas judul kartu "Template Word (.docx)" (ganda), sedangkan Single Type tidak merender label luar sama sekali, dan ComponentField tidak punya case document_template.
BooleanField (boolean-field.tsx):
Di Entry Editor tampil inline di kanan switch (tanpa \*), sedangkan di Single Type & Component label di atas switch menyisakan tombol switch polos tanpa label status "Aktif / Nonaktif".
SeoField vs SEOAnalyzerPanel:
Pratinjau Google SERP muncul dua kali (di dalam field SEO dan di tab kanan SEO, yang masih hardcode URL example.com/... di seo-analyzer-panel.tsx:88).
Aksesibilitas & Campuran Bahasa:
Label luar tidak memiliki htmlFor yang terhubung ke input (klik label tidak memfokuskan input), dan error tidak diteruskan ke input (tidak ada border merah / aria-invalid).
Masih ada placeholder/label Inggris di validation-fields.tsx, markdown-field.tsx, media-field.tsx, badge "Repeatable", Bulk Edit "True"/"False", serta status Inggris (Published/In Review) di koleksi vs Indonesia (Terbit/Draft) di Single Type. 2. Analisa Relasi Tampil ID (Seharusnya Nama/Judul Target)
A. Mengapa Select Relasi (RelationSelectField) Masih Menampilkan ID?

Di relation-select-field.tsx:

Dropdown mencetak entry.id mentah di setiap opsi tanpa subtitle (L479–483):
Untuk model sederhana seperti Kategori (name, slug) yang tidak cocok dengan daftar subtitleKeys, baris kedua setiap item dropdown jatuh ke <span className="font-mono">{entry.id}</span> — menampilkan CUID panjang di bawah nama.
Koleksi Target > 100 Entri Langsung Jadi Potongan ID 8 Karakter (L134–138, L366, L414):
Hanya mengambil page: 1, pageSize: 100. Tidak ada hydrate by selected IDs — jika entri target terpilih berada di luar 100 baris terbaru (atau setelah user mengetik pencarian), entryCache[id] kosong dan UI menampilkan id.substring(0, 8).
Kedipan Raw ID saat Mount Multi-Select (L366):
Single-select mengecek loading ? "Memuat..." : ..., tetapi multi-select tidak — sehingga chip langsung berkedip menampilkan potongan CUID sebelum fetch selesai.
Bug Heuristik Label — Bisa Mengambil CUID Relasi Lain sebagai Nama (relation-labels.ts:46, 88 & relation-select-field.tsx:203, 244):
priorityKeys mencantumkan "kategori", "pejabat", "pegawai", "instansi", "dinas", "perusahaan". Jika model target punya field relasi bernama kategori (yang nilainya adalah CUID!) dan field judulnya bernama misal headline/kode_item, maka fungsi justru mengambil CUID field kategori sebagai nama!
Fallback tahap 3 mengambil string pertama < 120 karakter (tidak menolak pola CUID ^c[a-z0-9]{20,}$, UUID, path /upload/..., atau tanggal ISO), sehingga sering berakhir menampilkan ID/path.
Tidak ada konfigurasi displayField di relation-field-config.tsx agar developer/admin bisa menetapkan field judul eksplisit per relasi (mis. nama_kategori, title, customer-name).
Relasi ke Single Type Rusak End-to-End:
RelationSelectField (L128) menyimpan singleType.id (CUID) dan memanggil getSingleTypeBySlugAction (ditolak Forbidden untuk role non-admin seperti editor!). Sementara content-resolver.ts mengharapkan slug, dan dynamic-validator.ts hanya memeriksa contentType sehingga simpan gagal validasi.
B. Mengapa Tabel & Permukaan Lain Juga Menampilkan ID Relasi?
batchFetchRelationLabels (relation-labels.ts) memiliki 5 bug struktural:
Bug Kritis BYODB / Dedicated DB (L227): Memanggil tenantDb.contentType.findMany(...). Pada workspace dengan database terpisah (BYODB/dedicated) di mana metadata ContentType berada di master db dan data ContentEntry di tenantDb, query ini mengembalikan [] sehingga batchFetchRelationLabels mengembalikan {} — seluruh kolom relasi di tabel berubah jadi ID 8 karakter!
Mismatch Key Target (L196): Hanya membaca field.relationSlug dan mengabaikan options.targetSlug / options.targetContentType (dan cms/content/[slug]/page.tsx tidak menjalankan parseSchemaFieldOptions() terlebih dulu). Demikian pula component-field.tsx:277–287 mengabaikan options.multiple === true dan targetContentType.
Tidak Rekursif ke Komponen/Repeater (L163): Hanya memindai field top-level f.type === "relation". Relasi di dalam komponen atau repeater tidak pernah di-resolve.
Mengabaikan Global Content Entries & Soft-Deleted Targets (L257–258): tenantId tanpa OR: [{ tenantId }, { tenantId: null }] dan deletedAt: null membuat target global atau target yang terhapus di sampah tampil sebagai raw 8-char ID (tanpa badge "Terhapus").
SingleType Locale (L294–299): Mengambil st.tenants?.[0]?.data secara acak tanpa memprioritaskan locale default.
Permukaan CMS yang Sama Sekali Belum Memakai relationLabels:
Pratinjau (cms/preview/[kind]/[id]/page.tsx & cms-preview-client.tsx): Tidak memanggil batchFetchRelationLabels() → relasi tunggal tampil CUID mentah, relasi jamak tampil JSON mentah di <pre>.
Ekspor CSV (content-entries-manager.tsx:393, 415): Mengekspor CUID mentah alih-alih nama relasi.
Riwayat Versi (content-history-sidebar.tsx:223): Diff JSON mentah menampilkan perubahan CUID ke CUID.
Kanban, Kalender, Sampah, & Recent Edits Dashboard: Tidak menerima relationLabels, sehingga model yang kolom utamanya relasi jatuh ke potongan CUID.
Relasi Member di Tabel & Pencarian (cms/content/[slug]/page.tsx:143–169): relatedSchemas hanya memuat contentType, sehingga sub-field Member (name, email) tidak tersedia untuk kolom/pencarian tabel. 3. Analisa Pengaturan Kolom Tabel & Penghapusan ID Default
A. Masalah ID & Pemilihan Kolom Default
ID Dipaksa Tampil di Bawah Kolom Pertama (content-entries-manager.tsx:1853–1857):
tsx
{colIdx === 0 && (
<span className="text-[10px] font-mono text-muted-foreground">
ID: {entry.id.substring(0, 10)}...
</span>
)}
Sub-teks ID: cmxdfhznd0... ini muncul paksa di setiap baris tabel (dan tidak konsisten: hilang jika kolom 0 berupa media/relasi), serta tidak bisa disembunyikan lewat pengaturan kolom. Hal serupa terjadi di header editor edit-entry-client.tsx:958 yang menampilkan ID: ... alih-alih nama/judul entri.
Fallback ["id"] Rusak (L298 & L1767):
Jika koleksi belum punya field, defaultColumns memakai ["id"], tetapi renderer membaca entry.data["id"] (bukan entry.id) sehingga tampil "-".
Pemilihan defaultColumns Tidak Cerdas (L295–299):
Hanya memotong fields.slice(0, 4) tanpa memprioritaskan field yang representatif untuk tabel.
Contoh nyata pada menu-items di ed454706faf3115b: 4 kolom default adalah Name, Slug, Description (richText HTML panjang!), Price (angka mentah 50000), sementara Main Image, Category (relasi), dan Is Available justru tersembunyi!
Seharusnya kolom default memilih maksimal 4–5 field paling informatif dengan prioritas: (1) media/gambar utama (thumbnail kecil) → (2) field judul/nama utama → (3) field relasi / kategori / select / status / harga / tanggal / boolean, sambil mengecualikan id, password, showInCms: false, seo, json, code, richText, component, repeater, dynamic_zone, document_template, dan slug (kecuali tidak ada field ringkas lain).
Kebocoran Field Tersembunyi & Password:
cms/content/[slug]/page.tsx:75–81 tidak menyaring field showInCms === false maupun type === "password", dan L160 juga meloloskan field password milik model relasi ke ColumnSettingsModal.
B. Bug pada ColumnSettingsModal & Penyimpanan Preferensi

Di column-settings-modal.tsx & content-entries-manager.tsx:481–507:

Kolom Hantu dari localStorage: Preferensi yang dimuat tidak pernah di-filter terhadap daftar kolom skema saat ini — field yang sudah dihapus/diganti slug-nya tetap tampil sebagai kolom kosong "-" dan membuat counter Aktif lebih besar dari total kolom.
Tidak Reset saat Pindah Content Type: useEffect hanya memanggil setVisibleColumns(parsed) jika key ada di localStorage, tanpa else setVisibleColumns(defaultColumns).
Belum Bisa Mengatur Urutan Kolom: Uncheck lalu check ulang memindahkan kolom ke urutan paling akhir; belum ada tombol Naik/Turun (reorder).
Grup Kolom Sistem Kosong: Interface ColumnDefinition sudah mendefinisikan group: "system", tetapi tidak ada kolom sistem opsional (Bahasa / Locale, Tanggal Dibuat, Tanggal Terbit, Jadwal Terbit, Penulis — dan ID hanya bila pengguna secara sadar memilihnya, default nonaktif).
Label Teknis di Modal: Menampilkan raw slug + tipe Inggris (is-available • boolean, related-menu-item.seo • seo) alih-alih label tipe Bahasa Indonesia yang bersih.
C. Pemformatan Data Sel Tabel yang Belum Sesuai Tipe (content-entries-manager.tsx:1750–1860)
Tipe Field Tampilan Saat Ini Seharusnya
currency Angka mentah 50000 Format Rupiah/mata uang (Rp 50.000)
percent Angka mentah 25 25%
rating Angka mentah 5 Bintang ★ 5/5
date / datetime ISO mentah 2026-12-16T...Z Format lokal 16 Des 2026 / 16 Des 2026, 14:30
select / multiselect Raw value (processing) label opsi (Processing) + badge chip untuk multi
boolean Teks polos Ya / Tidak Badge warna ringkas (Hijau Ya / Abu Tidak)
color Teks #2563EB polos Swatch warna kecil + kode hex
tags Teks dipisah koma Badge pil #tag (maks 3 + +N)
file Tag <img> rusak → kotak kosong Ikon dokumen + nama file ringkas
mediaMultiple Hanya thumbnail ke-1 Thumbnail ke-1 + badge +N
component / repeater / dynamic*zone JSON.stringify(obj) mentah ({"\_uid":...}) Ringkasan ramah manusia (judul item pertama atau badge 3 item)
location {"lat":-6.2,"lng":106.8} mentah Ikon pin + koordinat ringkas -6.2088, 106.8456
code / json JSON.stringify(obj) mentah Badge bahasa (JSON, JS) + pratinjau singkat
relation.subField String(subVal) → [object Object] untuk tipe objek Menggunakan formatter yang sama sesuai tipe sub-field + pemisah rapi untuk multi-relasi 4. Audit Keseluruhan Fitur Lain di /dashboard/ed454706faf3115b/cms/*
Fitur / Halaman Temuan Utama (Bug & Celah UX) Lokasi
Overview CMS (/cms) 1) recentEntries menyembunyikan entri yang terakhir diedit oleh super*admin (L184–186) sehingga daftar sering kosong saat QA/admin bekerja. 2) recentEntryTitle memakai regex terlalu sempit sehingga jatuh ke CUID 8 karakter. 3) Koleksi dipotong maks 8 tanpa tautan "Lihat Semua", tanpa pintasan Single Types, dan tanpa panel "Menunggu Review Saya". cms/page.tsx
Ekspor CSV & Impor JSON 1) CSV_STRUCTURAL_TYPES tidak menyertakan seo, button, phone, dateRange, location, code, tags, multiselect → menghasilkan literal [object Object] di file CSV. 2) Ekspor > 2.000 entri terpotong diam-diam tanpa notifikasi (payload.truncated). 3) Impor JSON tidak meneruskan locale & documentId sehingga seluruh entri impor dipaksa ke "id" dan memutus relasi terjemahan. content-entries-manager.tsx:393–425, import/route.ts:90–94
Kanban & Kalender 1) Drag kartu Kanban ke kolom SCHEDULED selalu gagal karena tidak ada dialog pilih tanggal/jam jadwal. 2) Kanban mengabaikan statusFilter dan thumbnail gagal pada URL /api/media/serve/... tanpa ekstensi. 3) Kalender hanya memplot scheduledAt/publishedAt sistem, belum bisa memilih field date milik koleksi (mis. delivery-date di pre-orders). content-kanban-board.tsx:144, 276, content-calendar-view.tsx:39–43
Daftar Entri, Bulk & Sampah 1) Badge jumlah di header menampilkan jumlah halaman termuat (filteredEntries.length, maks 100/200) bukan total server (initialTotalCount). 2) Bulk bar mengharuskan canEditEntry, memblokir role custom yang hanya punya izin hapus/publikasi; Bulk Edit belum mendukung relation/tags/multiselect. 3) Tampilan Sampah tanpa pencarian, tanpa paginasi > 100, dan tanpa tombol pulihkan/kosongkan massal. content-entries-manager.tsx:1057, 1484, 2065
Multi-Bahasa (Locale) 1) Mengganti LocalePicker pada editor entri koleksi mengubah kolom locale entri tersebut secara in-place, bukan mengelola entri terjemahan saudara (documentId). 2) Belum ada filter bahasa maupun kolom bahasa di tabel koleksi. 3) Fitur AI "Terjemahkan Entri" di ai-copilot-panel.tsx:291–314 masih hardcode hanya id/en (belum mendukung 119 WORLD_LOCALES). edit-entry-client.tsx:1153, ai-copilot-panel.tsx
Single Types (/cms/single-types) 1) Akses edit dikunci keras hanya owner/admin (single-types.ts:34–36) sehingga role editor tidak bisa mengelola halaman statis. 2) Belum ada inline fieldErrors, autosave draft, riwayat versi, serta select/multiselect hanya membaca options.choices (mengabaikan options.options). 3) Tombol "Edit Konten" dari halaman Pratinjau menghilangkan ?locale=. single-types/[slug]/page.tsx, preview/[kind]/[id]/page.tsx:190
Editor Entri & Field Renderers 1) Deteksi dirty state memakai reference equality formData !== savedData (membatalkan ketikan tetap dianggap kotor). 2) integer/decimal/float tidak ada di switch editor top-level (jatuh ke <Input> teks biasa); repeater tidak mengenali alias dynamicZone/dynamic_zone. 3) PasswordField tidak punya disabled & tidak memberi petunjuk bahwa kosong = pertahankan password lama. 4) AdvancedField location tidak meneruskan disabled ke MapPicker (viewer masih bisa menggeser pin). 5) Opsi konfigurasi field (currency, min/max/step, maxRating) diabaikan beberapa renderer. create-entry-client.tsx, edit-entry-client.tsx
Media Picker (MediaLibraryDialog) Belum ada navigasi folder, pencarian server-side, paginasi > 500 aset, dan multi-select untuk MediaMultipleField (harus buka-tutup modal tiap 1 foto); masih memakai sonner terpisah dari useToast. media-library-dialog.tsx
Workflow, Reviewer & Riwayat 1) reviewer-assignment.tsx:55 hanya mengecek super_admin (bukan isPlatformStaff / customPermissions) dan tetap fetch /members untuk non-admin. 2) Tombol "Riwayat" terselip kecil di bawah tab Workflow dan hanya menampilkan diff JSON mentah. reviewer-assignment.tsx, content-history-sidebar.tsx
Pengaturan CMS Studio Belum ada pengaturan khusus CMS Studio per model/workspace (mis. memilih displayField default per model untuk relasi & judul baris, default kolom tabel per model, locale default tampilan, dan kerapatan tabel). — 5. Rencana Perbaikan Terstruktur (4 Tahap Rekomendasi)
Tahap 1 — Relasi Manusiawi di Semua Tempat (Prioritas Tertinggi)
Perbaiki relation-labels.ts:
Gunakan master db untuk query metadata ContentType (bukan tenantDb) agar workspace BYODB/dedicated DB tidak pernah gagal resolve relasi.
Normalisasi target slug dari field.relationSlug || opts.targetSlug || opts.targetContentType || opts.relationTarget.
Dukungan displayField / subtitleField eksplisit dari konfigurasi field, lalu bersihkan heuristik agar menolak CUID (^c[a-z0-9]{20,}$), UUID, path /upload/..., dan tanggal ISO (dan tidak salah mengambil field relasi kategori/pejabat sebagai nama).
Rekursif ke dalam field component, repeatable component, dan repeater/dynamic_zone; dukung target global (tenantId: null), locale default Single Type, dan label "Entri Terhapus" untuk target soft-deleted.
Perbaiki relation-select-field.tsx:
Tambahkan hydrate by selected IDs (server action/endpoint lookup ID terpilih) agar koleksi > 100 entri dan hasil pencarian tidak pernah menampilkan ID 8 karakter.
Hapus tampilan raw entry.id di baris dropdown (L482) — tampilkan hanya nama jelas + subtitle bermakna (jika ada) + status bila relevan.
Gunakan nama koleksi ramah manusia di placeholder & footer (bukan raw slug), tampilkan "Memuat..." pada chip multi-select saat loading, dan perbaiki relasi Single Type (akses editor, simpan/validasi konsisten).
Tambahkan Pilihan Field Tampilan (Display Field) di relation-field-config.tsx agar pemilik skema bisa memilih persis kolom target yang tampil (mis. Nama Kategori, Judul Berita).
Terapkan relationLabels secara merata di Pratinjau (cms-preview-client), Ekspor CSV, Kanban, Kalender, Sampah, dan Dashboard CMS Recent Edits, serta dukung sub-field Member di relatedSchemas.
Tahap 2 — Penyatuan Label & Shared <FieldFrame> + <DynamicFieldRenderer>
Ekstrak 1 wrapper <FieldFrame> + 1 <DynamicFieldRenderer> bersama untuk menggantikan 4 salinan switch di create-entry-client, edit-entry-client, single-types, dan component-field.
Hilangkan seluruh label & baris header ganda:
Gabungkan badge kardinalitas relasi (Banyak ke Satu, dll.) & tombol AI sejajar di satu baris label tunggal (tidak ada baris header kedua di RelationSelectField maupun SlugField).
Rapikan ComponentField & DynamicZoneField: satu kotak visual (tanpa double-border), tanda wajib * konsisten, hilangkan jargon "Dynamic Zone" → "Daftar Blok Konten", tampilkan ringkasan isi item di header accordion repeatable (Hero — Selamat Datang), dan seragamkan tipografi inner field.
Seragamkan BooleanField (switch + label status "Aktif"/"Nonaktif" + \*), DocumentTemplateField, dan hapus duplikasi SERP preview.
Hubungkan htmlFor ↔ id, teruskan error + aria-invalid + disabled ke semua field renderer (termasuk MapPicker, PasswordField, integer/decimal/float), dan seragamkan 100% copy ke Bahasa Indonesia.
Tahap 3 — Pengaturan Kolom Tabel & Pemformatan Data Sesuai Tipe
Hapus sub-teks paksa ID: ... di bawah kolom pertama (content-entries-manager.tsx:1853–1857) dan ganti ID: ... di header edit-entry-client.tsx:958 dengan judul/nama entri.
Pemilihan defaultColumns Cerdas: otomatis memilih 4–5 field paling informatif (thumbnail media + nama/judul + relasi/kategori + harga/select/tanggal/boolean), mengecualikan id, password, showInCms: false, seo, json, code, richText, component, repeater.
Upgrade column-settings-modal.tsx:
Intersect & bersihkan kolom hantu dari localStorage + reset otomatis saat pindah Content Type.
Tambahkan tombol ubah urutan kolom (Naik/Turun) + grup Kolom Sistem Opsional (Bahasa/Locale, Penulis, Dibuat, Dipublikasikan, Jadwal, dan ID sebagai opsi off-by-default).
Filter field password & showInCms: false (termasuk di relatedSchemas), tampilkan label tipe ramah Bahasa Indonesia.
Formatter Sel Tabel Lengkap untuk seluruh 17 tipe field (currency, percent, rating, date/datetime, select/multiselect, boolean, color, tags, file, mediaMultiple, component/repeater/dynamic_zone, location, code/json, dan relation.subField).
Tahap 4 — Perbaikan Fitur CMS Studio Lainnya
Perbaiki Ekspor CSV (hilangkan [object Object], tampilkan label relasi, peringatan truncated) & Impor JSON (pertahankan locale & documentId).
Perbaiki Kanban (modal pilih jadwal saat drag ke SCHEDULED, hormati statusFilter, fix thumbnail /api/media/serve) & Kalender (pilih field tanggal koleksi).
Perbaiki header total entri (initialTotalCount), Bulk Bar RBAC & Bulk Edit (relation/tags), multi-locale Copilot (119 bahasa), akses editor di Single Types + inline errors + ?locale= preview, multi-select & folder di MediaLibraryDialog, dan Overview Dashboard CMS (recentEntries tidak membuang editan super_admin).
