// The smallest runnable site that reads SaCMS content. It is wiring only:
// no components, no styling, no design. The agent builds those.

export type ScaffoldFramework = "next" | "html"

const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n"

function nextFiles(): { path: string; content: string }[] {
  return [
    { path: "package.json", content: json({
      name: "sacms-site",
      private: true,
      scripts: { dev: "next dev", build: "next build", start: "next start", typecheck: "tsc --noEmit" },
      dependencies: { "@sacms/sdk": "^2.1.0", next: "^16.0.0", react: "^19.0.0", "react-dom": "^19.0.0", "sanitize-html": "^2.17.0", "server-only": "^0.0.1" },
      devDependencies: { "@types/node": "^22.0.0", "@types/react": "^19.0.0", "@types/react-dom": "^19.0.0", typescript: "^5.0.0" },
    }) },
    { path: "tsconfig.json", content: json({
      compilerOptions: {
        target: "ES2022", lib: ["dom", "dom.iterable", "esnext"], strict: true, noEmit: true, module: "esnext",
        moduleResolution: "bundler", jsx: "react-jsx", esModuleInterop: true, skipLibCheck: true, isolatedModules: true,
        resolveJsonModule: true, incremental: true, plugins: [{ name: "next" }], paths: { "@/*": ["./*"] },
      },
      include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
      exclude: ["node_modules"],
    }) },
    { path: "app/layout.tsx", content: `import type { Metadata } from "next"
import { readSiteSettings, siteSeo } from "@sacms/sdk/next/site"

export async function generateMetadata(): Promise<Metadata> {
  const seo = siteSeo(await readSiteSettings())
  return { title: seo.title || "Beranda", description: seo.description }
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  )
}
` },
    { path: "app/page.tsx", content: `import { getHomepage } from "@sacms/sdk/next/content"

export default async function Page() {
  const home = await getHomepage()
  if (home.status === "error") return <main><p role="alert">{home.message}</p></main>
  if (home.status === "empty") return <main><p>Belum ada konten beranda.</p></main>
  return <main><pre>{JSON.stringify(home.data, null, 2)}</pre></main>
}
` },
    { path: ".env.example", content: "NEXT_PUBLIC_SACMS_API_URL={{SACMS_API_URL}}\nNEXT_PUBLIC_SACMS_TENANT={{SACMS_TENANT_SLUG}}\nSACMS_API_KEY={{SACMS_API_KEY}}\n" },
  ]
}

function htmlFiles(apiUrl: string, tenant: string): { path: string; content: string }[] {
  return [
    { path: "index.html", content: `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Beranda</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <main id="app">Memuat…</main>
  <script type="module" src="app.js"></script>
</body>
</html>
` },
    { path: "app.js", content: `// Published content is public: no token in browser code.
const API = ${JSON.stringify(apiUrl.replace(/\/$/, ""))}
const TENANT = ${JSON.stringify(tenant)}

const app = document.getElementById("app")
try {
  const response = await fetch(\`\${API}/api/public/\${TENANT}/single/homepage\`)
  if (response.status === 404) app.textContent = "Belum ada konten beranda."
  else if (!response.ok) throw new Error(\`HTTP \${response.status}\`)
  else {
    const { data } = await response.json()
    const pre = document.createElement("pre")
    pre.textContent = JSON.stringify(data, null, 2)
    app.replaceChildren(pre)
  }
} catch (error) {
  app.textContent = \`Konten tidak bisa dimuat: \${error.message}\`
}
` },
    { path: "styles.css", content: "body { font-family: system-ui, sans-serif; margin: 0; padding: 1rem; }\npre { white-space: pre-wrap; }\n" },
  ]
}

export function frontendScaffold(framework: ScaffoldFramework, apiUrl: string, tenant: string) {
  return framework === "next" ? nextFiles() : htmlFiles(apiUrl, tenant)
}
