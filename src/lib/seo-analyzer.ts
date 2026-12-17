export interface SEOAnalysis {
  score: number
  wordCount: number
  readingMinutes: number
  serpPreview: {
    title: string
    description: string
    slug: string
  }
  results: {
    label: string
    status: "good" | "warning" | "error"
    message: string
  }[]
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>?/gm, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
}

export function analyzeSEO(data: Record<string, any> = {}, fields: Array<{ slug: string; name?: string; type: string }> = []): SEOAnalysis {
  const results: SEOAnalysis["results"] = []
  let score = 100

  // 1. Dynamically detect SEO, Slug, Title, Body, Summary, and Media fields from schema
  const seoField = fields.find((f) => f.type === "seo")
  const seoObj =
    seoField && data[seoField.slug] && typeof data[seoField.slug] === "object"
      ? (data[seoField.slug] as Record<string, unknown>)
      : {}

  const slugField = fields.find((f) => f.type === "slug" || f.slug === "slug")
  const slugVal = String((slugField ? data[slugField.slug] : data.slug) || "").trim()

  const titleField =
    fields.find((f) => f.type === "text" && /(title|judul|name|nama|headline)/i.test(f.slug)) ||
    fields.find((f) => f.type === "text")
  const rawTitle = String(
    seoObj.meta_title ||
      (titleField ? data[titleField.slug] : "") ||
      data.judul_berita ||
      data.judul ||
      data.title ||
      data.name ||
      "",
  ).trim()

  const richFields = fields.filter((f) => ["richText", "markdown"].includes(f.type))
  const rawBodyHtml = richFields
    .map((f) => String(data[f.slug] || ""))
    .filter(Boolean)
    .join("\n") || String(data.konten || data.content || data.body || "")
  const plainBody = stripHtml(rawBodyHtml)

  const summaryField = fields.find(
    (f) => f.type === "textarea" || /(ringkasan|summary|excerpt|description|deskripsi)/i.test(f.slug),
  )
  const rawDescription = String(
    seoObj.meta_description ||
      (summaryField ? stripHtml(String(data[summaryField.slug] || "")) : "") ||
      stripHtml(String(data.ringkasan || data.summary || data.description || "")),
  ).trim()

  const mediaFields = fields.filter((f) => ["media", "mediaMultiple", "image"].includes(f.type))
  const hasImage =
    Boolean(seoObj.og_image) ||
    mediaFields.some((f) => {
      const v = data[f.slug]
      return Array.isArray(v) ? v.length > 0 : Boolean(v)
    }) ||
    Boolean(data.gambar_utama || data.cover || data.image || data.thumbnail)

  // 2. Title / Meta Title (Ideal: 30-60 chars)
  if (!rawTitle) {
    results.push({ label: "Judul / Meta Title", status: "error", message: "Judul utama atau Meta Title belum diisi." })
    score -= 25
  } else if (rawTitle.length < 30) {
    results.push({ label: "Panjang Judul", status: "warning", message: `Terlalu singkat (${rawTitle.length} karakter). Target 30–60 karakter.` })
    score -= 10
  } else if (rawTitle.length > 60) {
    results.push({ label: "Panjang Judul", status: "warning", message: `Agak panjang (${rawTitle.length}/60 karakter), berpotensi terpotong di Google.` })
    score -= 5
  } else {
    results.push({ label: "Panjang Judul", status: "good", message: `Optimal (${rawTitle.length}/60 karakter).` })
  }

  // 3. Meta Description / Summary (Ideal: 110-160 chars)
  if (!rawDescription) {
    results.push({ label: "Meta Description", status: "warning", message: "Tambahkan ringkasan atau Meta Description untuk CTR lebih tinggi." })
    score -= 15
  } else if (rawDescription.length < 100) {
    results.push({ label: "Meta Description", status: "warning", message: `Agak singkat (${rawDescription.length} karakter). Ideal 110–160 karakter.` })
    score -= 5
  } else if (rawDescription.length > 160) {
    results.push({ label: "Meta Description", status: "warning", message: `Melebihi 160 karakter (${rawDescription.length}).` })
    score -= 5
  } else {
    results.push({ label: "Meta Description", status: "good", message: `Optimal (${rawDescription.length}/160 karakter).` })
  }

  // 4. URL Slug check (if schema has slug)
  if (slugField) {
    if (!slugVal) {
      results.push({ label: "URL Slug", status: "warning", message: "Slug URL kosong — akan dibuat otomatis saat disimpan." })
      score -= 5
    } else if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slugVal) && slugVal.length <= 75) {
      results.push({ label: "URL Slug", status: "good", message: `Slug bersih dan ramah SEO (/${slugVal}).` })
    } else {
      results.push({ label: "URL Slug", status: "warning", message: "Gunakan huruf kecil & tanda hubung (-) maksimal 75 karakter." })
      score -= 5
    }
  }

  // 5. Content Depth & Heading Structure (when long-form body exists)
  const words = plainBody ? plainBody.split(/\s+/).filter(Boolean) : []
  const wordCount = words.length
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 200))

  if (richFields.length > 0 || plainBody.length > 0) {
    if (wordCount === 0) {
      results.push({ label: "Isi Konten", status: "error", message: "Konten utama masih kosong." })
      score -= 25
    } else if (wordCount < 150) {
      results.push({ label: "Kedalaman Konten", status: "warning", message: `Masih tipis (${wordCount} kata). Usahakan minimal 250–300 kata.` })
      score -= 12
    } else {
      results.push({ label: "Kedalaman Konten", status: "good", message: `Cukup mendalam (${wordCount} kata · ~${readingMinutes} mnt baca).` })
    }

    const hasSubheadings = /<h[23]\b|^##\s+/im.test(rawBodyHtml)
    if (wordCount >= 180 && !hasSubheadings) {
      results.push({ label: "Struktur Heading (AEO)", status: "warning", message: "Tambahkan subjudul H2/H3 agar mudah dipahami pembaca & mesin AI." })
      score -= 8
    } else if (hasSubheadings) {
      results.push({ label: "Struktur Heading (AEO)", status: "good", message: "Struktur heading H2/H3 terdeteksi." })
    }
  }

  // 6. Visual Asset
  if (!hasImage) {
    results.push({ label: "Visual & Open Graph", status: "warning", message: "Tambahkan gambar unggulan atau OG Image untuk tampilan share yang menarik." })
    score -= 10
  } else {
    results.push({ label: "Visual & Open Graph", status: "good", message: "Gambar visual / Open Graph tersedia." })
  }

  return {
    score: Math.max(0, Math.min(100, score)),
    wordCount,
    readingMinutes,
    serpPreview: {
      title: rawTitle || "Judul Halaman | Nama Website",
      description: rawDescription || "Tambahkan deskripsi ringkas agar mesin pencari menampilkan cuplikan yang relevan...",
      slug: slugVal || "slug-halaman",
    },
    results,
  }
}
