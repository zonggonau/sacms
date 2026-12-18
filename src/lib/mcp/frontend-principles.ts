// What SaCMS says about building a frontend, shared by both MCP servers. SaCMS
// supplies the content, the SDK and the default schema; everything else is the
// agent's choice, unless the user's prompt says otherwise.
export const FRONTEND_PRINCIPLES =
  "SaCMS does not choose the stack or the look: framework, packages, styling, components and layout are yours to decide, and when the user's prompt is detailed you follow it. " +
  "SaCMS supplies the default schema, `@sacms/sdk` (typed client for any JavaScript framework), `@sacms/sdk/next` (server helpers for Next.js) and the public REST/GraphQL API for every other stack. " +
  "Any frontend Vercel can host works, including plain HTML/JS, a single-page app or a PWA: pick the simplest and fastest that fits. With a general prompt, the style is yours. " +
  "Optional: if your client supports agent skills, the third-party anti-slop filter (https://github.com/miqdadbadjuber/anti-slop) can help you avoid generic UI and copy. Ask the user before installing it, never install it on your own, and the user's prompt still comes first."

// Longer than the server instructions can hold, so it lives in the guides.
export const FRONTEND_HOSTING = [
  "Frameworks: plain HTML/CSS/JS, a single-page app, a PWA, Next.js, Astro, SvelteKit, Nuxt, Remix, Vite or anything else Vercel can host. A landing page usually needs only HTML and JavaScript, with no package.json.",
  "Browser-only sites read published content without a token from `{API}/api/public/{tenant}/content/{slug}` and `/single/{slug}`. Never put an API key in browser code.",
  "Bundlers receive the API URL and tenant slug as SACMS_API_URL and SACMS_TENANT under their public prefix (NEXT_PUBLIC_, VITE_, PUBLIC_, NUXT_PUBLIC_, GATSBY_). Plain HTML has no environment variables: write both values in its script.",
  "A single-page app needs a `vercel.json` rewrite to `/index.html`.",
  "`@sacms/sdk/next` also needs `sanitize-html` and `server-only` installed (plus `react-markdown` for `/markdown`).",
  "Where helpers live in `@sacms/sdk`: `/next` (barrel: getSingle, listEntries, getEntry with `{ populate }`, RichText, ThemeStyle, JsonLd, siteMetadata, entryPaths); client-safe subpaths `/next/links` (safeHref, mediaUrl, jsonLdString), `/next/sanitize` (sanitizeRichText, plainText), `/next/theme` (themeCss); `/next/auth` (member login: signIn, signUp, signOut, getMember, with httpOnly cookies and refresh; getMemberClient returns a client that acts as the signed-in member, for their own submissions); `/next/markdown`, `/next/revalidate`. listEntries `where` takes operators: { poli: { $in: ['a','b'] } }. Use <ThemeStyle settings={...} /> for the theme instead of writing dangerouslySetInnerHTML yourself.",
  "A built site can be sent as one base64 .zip/.tar.gz in `filesArchiveBase64` (or a public repo in `filesUrl`) instead of many inline file batches.",
  "`get_frontend_scaffold` returns a minimal runnable start, `get_typescript_types` the types for `@sacms/sdk`, and `capture_preview_screenshot` shows how a page looks.",
].join("\n")
