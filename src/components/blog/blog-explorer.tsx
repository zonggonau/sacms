"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export interface BlogPost {
  slug?: string
  id?: string
  title: string
  excerpt?: string
  content?: string
  category?: string
  date?: string
  author?: string
  author_avatar?: string
  cover_image?: string
  read_time?: string
  is_featured?: boolean
}

const ALL = "Semua"

function postSlug(post: BlogPost) {
  return post.slug || post.id || post.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
}

function summary(post: BlogPost) {
  if (post.excerpt) return post.excerpt
  const text = (post.content ?? "").replace(/<[^>]+>/g, "")
  return text.length > 160 ? `${text.slice(0, 160)}...` : text
}

export function BlogExplorer({ initialPosts }: { initialPosts: BlogPost[] }) {
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState(ALL)

  const categories = useMemo(
    () => [ALL, ...new Set(initialPosts.flatMap((post) => (post.category ? [post.category] : [])))],
    [initialPosts],
  )

  const posts = useMemo(() => {
    const q = query.toLowerCase().trim()
    const matching = initialPosts.filter((post) => {
      if (category !== ALL && post.category?.toLowerCase() !== category.toLowerCase()) return false
      return !q || [post.title, post.excerpt, post.content, post.category, post.author].some((text) => text?.toLowerCase().includes(q))
    })
    // The article marked as featured leads the list.
    return [...matching].sort((a, b) => Number(!!b.is_featured) - Number(!!a.is_featured))
  }, [initialPosts, query, category])

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap gap-x-5">
          {categories.length > 2 &&
            categories.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={category === name}
                onClick={() => setCategory(name)}
                className={cn(
                  "min-h-11 text-base cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  category === name
                    ? "font-medium text-foreground underline decoration-primary decoration-2 underline-offset-8"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {name}
              </button>
            ))}
        </div>
        <Input
          type="search"
          aria-label="Cari artikel blog"
          placeholder="Cari artikel"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-11 w-full md:w-72 text-base"
        />
      </div>

      {posts.length === 0 ? (
        <div className="space-y-4 border-y border-border py-12">
          <p className="text-base text-muted-foreground">
            {initialPosts.length === 0 ? "Belum ada artikel yang terbit." : "Tidak ada artikel yang cocok dengan pencarian ini."}
          </p>
          {initialPosts.length > 0 && (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => {
                setQuery("")
                setCategory(ALL)
              }}
            >
              Tampilkan semua artikel
            </Button>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {posts.map((post) => {
            const slug = postSlug(post)
            return (
              <li key={slug}>
                <Link href={`/blog/${slug}`} className="group grid grid-cols-1 sm:grid-cols-12 gap-x-8 gap-y-4 py-8">
                  <div className={cn("min-w-0", post.cover_image ? "sm:col-span-8" : "sm:col-span-10")}>
                    <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground group-hover:underline underline-offset-4 text-balance">
                      {post.title}
                    </h2>
                    <p className="mt-2 text-base text-muted-foreground leading-relaxed">{summary(post)}</p>
                    <p className="mt-3 text-sm text-muted-foreground">
                      {[post.category, post.date, post.read_time].filter(Boolean).join(", ")}
                    </p>
                  </div>
                  {post.cover_image && (
                    <img
                      src={post.cover_image}
                      alt=""
                      loading="lazy"
                      className="order-first sm:order-none sm:col-span-4 aspect-[16/10] w-full rounded-md border border-border object-cover"
                    />
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
