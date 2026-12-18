# @sacms/sdk

The official TypeScript SDK for **SaCMS** (SaaS Headless CMS). Connect any frontend application (Next.js, Vite, Astro, Nuxt, SvelteKit, or mobile apps) to your multi-tenant SaCMS workspaces with end-to-end type safety, auto-retries, fluent query building, and native GraphQL support.

---

## 🚀 Installation

Install via npm, bun, pnpm, or yarn:

```bash
npm install @sacms/sdk
# or
bun add @sacms/sdk
# or
pnpm add @sacms/sdk
```

---

## ⚡ Quick Start

```typescript
import { SaCMS } from "@sacms/sdk";

// Initialize the client
const sacms = new SaCMS({
  baseUrl: "https://your-sacms-instance.com", // or http://localhost:3000
  tenant: "agency-client-1",                   // Workspace slug or ID
  token: "cf_live_xxxxxxxxxxxx",               // Read-only or Full-Access API Token
});

// Fetch published articles
const articles = await sacms.collection("articles").findMany({
  filters: { category: { $eq: "technology" } },
  sort: "createdAt:desc",
  pagination: { page: 1, pageSize: 10 },
});

console.log(articles.data);
```

---

## 🧩 Fluent Query Builder

Enjoy a chainable, type-safe query syntax:

```typescript
const result = await sacms
  .collection("articles")
  .query()
  .where("category", "eq", "engineering")
  .where("viewCount", "gte", 100)
  .select(["title", "slug", "coverImage", "summary", "createdAt"])
  .populate(["author", "tags"])
  .sort("publishedAt:desc")
  .search("microservices")
  .status("PUBLISHED")
  .page(1)
  .limit(20)
  .fetch();

console.log(result.data);       // Typed array of entries
console.log(result.meta);       // Total count, page, and pagination info
```

---

## 📦 Core Features

### 1. Collections CRUD

```typescript
// 1. Query multiple entries
const posts = await sacms.collection("posts").findMany({
  filters: { status: { $eq: "PUBLISHED" } },
  fields: ["title", "slug", "content"],
  populate: ["author"],
});

// 2. Fetch single entry by ID — pass populate the same way findMany
// takes them; omitted, a relation field comes back as a raw id.
const post = await sacms.collection("posts").findOne("entry_cuid_123", {
  populate: ["author"],
});

// 3. Create entry (Requires Full-Access API Token)
// New entries created through the public API are always saved as DRAFT —
// the `status` param is accepted for forward-compatibility but has no
// effect on create today; publishing goes through the CMS's own review
// workflow (the dashboard, or an authenticated staff action), not this API.
const created = await sacms.collection("posts").create({
  data: {
    title: "How We Scaled Next.js to 1M Users",
    slug: "scaling-nextjs",
    content: "<p>Deep dive into architecture...</p>",
  },
});

// 4. Update entry
const updated = await sacms.collection("posts").update("entry_cuid_123", {
  data: { title: "Updated Title" },
});

// 5. Delete entry
await sacms.collection("posts").delete("entry_cuid_123");
```

### 2. Single Types (Global Settings, Landing, Header, Footer)

```typescript
// Fetch single type data
const siteSettings = await sacms.single("site_settings").find();
console.log(siteSettings.data.siteName);
console.log(siteSettings.data.logoUrl);

// Update single type (Requires Full-Access API Token)
await sacms.single("site_settings").update({
  siteName: "SaCMS Cloud Portal",
  announcementText: "Version 2.0 Released!",
});
```

### 3. GraphQL Query & Mutations

```typescript
const { data, errors } = await sacms.graphql(`
  query GetFeaturedArticles($limit: Int) {
    articles(limit: $limit, published: true, sort: "createdAt", order: "desc") {
      data {
        id
        title
        slug
        publishedAt
      }
      meta {
        total
      }
    }
  }
`, { limit: 5 });
```

---

## 🔮 Automated Type Generation CLI

Generate strict TypeScript definitions from your **real, live** schema — the CLI introspects your actual GraphQL schema over the network (no local database access needed, works against any SaCMS instance your token can reach):

```bash
npx @sacms/sdk generate \
  --url https://your-sacms-instance.com \
  --tenant my-tenant \
  --token cf_live_xxxx \
  --out src/types/sacms.ts
```

This writes one interface per Content Type / Single Type, plus a `SaCMSRegistry`-shaped type (named `SaCMSRegistry` in the file, but you can import it under whatever name you like). Pass it to `SaCMS` as a type argument for full, automatic per-slug intellisense — no `<Article>` on every call:

```typescript
import { SaCMS } from "@sacms/sdk";
import type { SaCMSRegistry } from "./types/sacms";

const sacms = new SaCMS<SaCMSRegistry>({ baseUrl, tenant, token });

const { data } = await sacms.collection("articles").findMany();
// data[0].title -> string, inferred from your real "articles" Content Type — no explicit <Article> needed
```

Without a registry type argument, `SaCMS` is untyped by default (every `collection()`/`single()` call accepts any slug and returns `Record<string, unknown>`, or an explicit generic you pass per call) — there is no tenant-specific schema baked into the package itself.

---

## 👤 Member Authentication

For apps with end-user accounts (a SaaS dashboard, a forum, a marketplace — anything where *visitors*, not just your backend, sign in), use `sacms.auth`. This is separate from the `token` you configured `SaCMS` with: that's your workspace's own service credential, used for every other method above. Member auth is stateless — the SDK doesn't store sessions for you; keep the tokens `login`/`register`/`refresh` return wherever your app keeps its own session state (a cookie, usually), and pass the current one back in on each authenticated call.

```typescript
// Sign up / sign in
const session = await sacms.auth.register({ email, password, name });
// or: const session = await sacms.auth.login(email, password);
if ("requiresEmailVerification" in session) {
  // registration succeeded but needs email confirmation before a session is issued
} else {
  // session.user, session.accessToken, session.refreshToken, session.expiresIn
}

// Authenticated calls use that member's own accessToken, not your service token
const { user } = await sacms.auth.me(session.accessToken);
await sacms.auth.updateMe(session.accessToken, { name: "New Name" });
await sacms.auth.changePassword(session.accessToken, { currentPassword, password, passwordConfirmation });

// Refresh when the access token expires (rotates the refresh token too)
const refreshed = await sacms.auth.refresh(session.refreshToken);

// Sign out (revokes the refresh token server-side)
await sacms.auth.logout(session.refreshToken);

// Forgot/reset password, and consuming an email-verification link
await sacms.auth.forgotPassword(email);
await sacms.auth.resetPassword({ code, password, passwordConfirmation });
await sacms.auth.confirmEmail(code);
await sacms.auth.resendConfirmation(email);

// Signed-in devices: list them, or sign the other ones out
const { sessions } = await sacms.auth.sessions(session.accessToken);
await sacms.auth.revokeSessions(session.accessToken, { keepRefreshToken: session.refreshToken });

// Act as the member: entries belong to them, and private types return only their own
const asMember = new SaCMS({ baseUrl, tenant, token: session.accessToken });
await asMember.collection("pendaftaran").create({ data: { nama: "Budi" } });
const mine = await asMember.collection("pendaftaran").findMany({ status: "ALL" }); // or ["DRAFT", "PUBLISHED"]
// In Next.js: const asMember = await getMemberClient(); from "@sacms/sdk/next/auth"
```

---

## 🛠️ Framework Integration Recipes

### Next.js 15/16 App Router (Server Component)

```typescript
// app/blog/page.tsx
import { SaCMS } from "@sacms/sdk";

const sacms = new SaCMS({
  baseUrl: process.env.SACMS_BASE_URL!,
  tenant: process.env.SACMS_TENANT!,
  token: process.env.SACMS_API_TOKEN!,
});

export default async function BlogPage() {
  const { data: posts } = await sacms.collection("articles").findMany({
    sort: "createdAt:desc",
    pagination: { pageSize: 12 },
  });

  return (
    <div className="grid grid-cols-3 gap-6">
      {posts.map((post: any) => (
        <article key={post.id} className="border p-4 rounded-xl">
          <h2 className="font-bold text-lg">{post.title}</h2>
          <p className="text-gray-600">{post.summary}</p>
        </article>
      ))}
    </div>
  );
}
```

### Astro (SSG & Dynamic Static Paths)

```astro
---
// src/pages/blog/[slug].astro
import { SaCMS } from "@sacms/sdk";

export async function getStaticPaths() {
  const sacms = new SaCMS({
    baseUrl: import.meta.env.SACMS_BASE_URL,
    tenant: import.meta.env.SACMS_TENANT,
    token: import.meta.env.SACMS_API_TOKEN,
  });

  const { data: articles } = await sacms.collection("articles").findMany();

  return articles.map((article: any) => ({
    params: { slug: article.slug },
    props: { article },
  }));
}

const { article } = Astro.props;
---

<main class="max-w-3xl mx-auto py-12">
  <h1 class="text-3xl font-bold">{article.title}</h1>
  <div class="prose mt-6" set:html={article.content} />
</main>
```

---

## ⏱️ Timeouts, Retries, and Next.js Caching

Every request has a default 15s timeout, configurable per client or per call:

```typescript
const sacms = new SaCMS({ baseUrl, tenant, token, timeoutMs: 30_000 }); // client default

await sacms.collection("articles").findMany(undefined, { timeoutMs: 5_000 }); // per-call override
```

A `429` response is always retried (with backoff, honoring `Retry-After`) regardless of method — the server never processed that request at all, so retrying is always safe. A genuine network failure (DNS, connection reset — as opposed to a deliberate timeout, which is never retried) is only retried for a read (`findMany`/`findOne`/`find`): retrying a `create`/`update`/`delete`/single-type `update` on a dropped connection would risk writing the same data twice, since there's no way to know whether the server already received it before the connection died.

Every method's last argument also passes extra options straight through to the underlying `fetch()` — including Next.js's own data-cache controls, so you don't need to wrap calls in `unstable_cache` yourself:

```typescript
const { data } = await sacms.collection("articles").findMany(
  { sort: "createdAt:desc" },
  { next: { revalidate: 60, tags: ["articles"] } }, // Next.js App Router cache
);
```

---

## 🛡️ Error Handling

```typescript
import { SaCMS, SaCMSError } from "@sacms/sdk";

try {
  const result = await sacms.collection("articles").findOne("invalid-id");
} catch (error) {
  if (error instanceof SaCMSError) {
    // error.status is the real HTTP status for an API-level error (404, 403, …),
    // or 0 for a network failure/timeout — see "Timeouts, Retries, and Next.js
    // Caching" above for exactly which of those get retried before being thrown.
    console.error(`SaCMS API Error [HTTP ${error.status}]: ${error.message}`);
  } else {
    console.error("Unexpected error:", error);
  }
}
```

---

## 📄 License
MIT © [SaCMS Team](https://sacms.cloud)

---

## Next.js layer: `@sacms/sdk/next`

Server helpers for Next.js 16 (App Router) sites built on SaCMS, used by SaCMS catalog Website Templates. The core SDK above stays framework-free: nothing under `@sacms/sdk` itself imports React or Next. The layer lives in subpaths and loads only where you import it.

Install the peers that the subpaths you use need (all optional for core SDK users):

```bash
npm install @sacms/sdk next react react-dom server-only sanitize-html
npm install react-markdown   # only for @sacms/sdk/next/markdown
```

| Subpath | What it gives you |
| --- | --- |
| `@sacms/sdk/next/env` | `readEnv()`: reads `SACMS_BASE_URL`, `SACMS_TENANT`, `SACMS_API_TOKEN`, or the names SaCMS injects on deploy (`NEXT_PUBLIC_SACMS_API_URL`, `NEXT_PUBLIC_SACMS_TENANT`, `SACMS_API_KEY`) |
| `@sacms/sdk/next/server` | `getSacms()`, `getSacmsWriter()`, `getSacmsAdmin()`: server-only clients |
| `@sacms/sdk/next/content` | `getSingle`, `getSiteSettings`, `getHomepage`, `listEntries`, `getEntry`, `entryPaths`; every read returns `ok`, `empty` or `error` |
| `@sacms/sdk/next/cache` | `readOptions()`: `no-store` by default, tag `sacms` when `SACMS_CACHE=1` |
| `@sacms/sdk/next/revalidate` | `createRevalidateHandler()` for the SaCMS webhook (`SACMS_WEBHOOK_SECRET`) |
| `@sacms/sdk/next/render` | `<RichText>`, `<JsonLd>`, `hasText()`: unstyled and sanitized |
| `@sacms/sdk/next/markdown` | `<Markdown>`, `<CmsText>` (short fields that may hold HTML or Markdown) |
| `@sacms/sdk/next/sanitize` | `sanitizeRichText`, `inlineHtml`, `plainText` |
| `@sacms/sdk/next/links` | `safeHref`, `safeUrl`, `mediaUrl`, `jsonLdString` (safe in client components) |
| `@sacms/sdk/next/site` | `readSiteSettings`, `siteIdentity`, `resolveSiteUrl`, `siteSeo`, `titleTemplate` |
| `@sacms/sdk/next/seo` | `siteMetadata`, `siteJsonLd`, `createSitemap`, `createRobots` |
| `@sacms/sdk/next/theme` | `themeCss`, `brandCss`, `googleFontsHref`: validated CSS from site-settings |
| `@sacms/sdk/next` | Everything above except `revalidate` and `markdown`, for server files |

```tsx
// app/destinasi/[slug]/page.tsx
import { notFound } from "next/navigation"
import { getEntry } from "@sacms/sdk/next/content"
import { RichText } from "@sacms/sdk/next/render"

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const res = await getEntry("destinasi", (await params).slug)
  if (res.status === "empty") notFound()
  if (res.status === "error") throw new Error(res.message) // never render an error as empty
  return <article><h1>{String(res.entry.title)}</h1><RichText html={res.entry.body} className="prose" /></article>
}
```

```ts
// app/sitemap.ts
export default createSitemap({ collections: ["destinasi"] })
// app/robots.ts
export default createRobots()
// app/api/revalidate/route.ts
export const POST = createRevalidateHandler()
```

Rules the layer keeps: tokens stay on the server (`server-only`), richText reaches the page only through `sanitizeRichText`, CMS links go through `safeHref`, and a 404 for a model means "not created in this workspace" (`empty`), while a wrong tenant, a network failure or a 5xx is an `error`.
