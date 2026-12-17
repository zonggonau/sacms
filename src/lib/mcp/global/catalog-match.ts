// Ranks catalog templates against a website brief for begin_website_project.

const STOPWORDS = new Set([
  "dan", "atau", "untuk", "yang", "dengan", "dari", "saya", "buat", "buatkan", "bikin", "situs", "website", "web",
  "template", "halaman", "modern", "company", "profile", "the", "and", "for", "with", "site", "page",
])

function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOPWORDS.has(w))
}

/** Items that share at least one meaningful word with the query, best first. Ties keep the input order. */
export function rankCatalog<T extends { name: string; slug: string; category?: string | null; description?: string | null }>(
  items: T[],
  query: string,
  limit = 8,
): T[] {
  const terms = new Set(words(query))
  return items
    .map((item) => {
      const title = new Set(words(`${item.name} ${item.slug}`))
      const category = new Set(words(item.category ?? ""))
      const description = new Set(words(item.description ?? ""))
      let score = 0
      for (const term of terms) score += title.has(term) ? 3 : category.has(term) ? 2 : description.has(term) ? 1 : 0
      return { item, score }
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item)
}
