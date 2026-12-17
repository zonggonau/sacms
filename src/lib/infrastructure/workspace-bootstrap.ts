import type { WebsiteTemplateFile } from "@/lib/validations/website-template"

/**
 * Modern Next.js 16 + TypeScript + Tailwind CSS v4 + shadcn/ui + Lucide + SaCMS API
 * bootstrap scaffold for fresh Workspace MCP preview sessions (when no template has
 * been applied yet). Replaces the legacy 3-file bare JSX fallback so ChatGPT and IDEs
 * start from a real, styled, typed shadcn/ui foundation.
 */
export function buildModernWorkspaceBootstrap(tenantSlug: string): WebsiteTemplateFile[] {
  return [
    {
      path: "package.json",
      encoding: "utf-8",
      content: JSON.stringify(
        {
          name: `sacms-${tenantSlug}`.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
          version: "1.0.0",
          private: true,
          scripts: {
            dev: "next dev",
            build: "next build",
            start: "next start",
            lint: "next lint",
          },
          dependencies: {
            next: "16.1.6",
            react: "19.0.0",
            "react-dom": "19.0.0",
            "class-variance-authority": "^0.7.1",
            clsx: "^2.1.1",
            "tailwind-merge": "^3.0.1",
            "lucide-react": "^0.475.0",
            "isomorphic-dompurify": "^2.22.0",
          },
          devDependencies: {
            typescript: "^5.7.3",
            "@types/node": "^22.10.0",
            "@types/react": "^19.0.0",
            "@types/react-dom": "^19.0.0",
            tailwindcss: "^4.0.6",
            "@tailwindcss/postcss": "^4.0.6",
          },
        },
        null,
        2,
      ),
    },
    {
      path: "tsconfig.json",
      encoding: "utf-8",
      content: JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            lib: ["dom", "dom.iterable", "esnext"],
            allowJs: true,
            skipLibCheck: true,
            strict: true,
            noEmit: true,
            esModuleInterop: true,
            module: "esnext",
            moduleResolution: "bundler",
            resolveJsonModule: true,
            isolatedModules: true,
            jsx: "preserve",
            incremental: true,
            plugins: [{ name: "next" }],
            paths: { "@/*": ["./src/*"] },
          },
          include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
          exclude: ["node_modules"],
        },
        null,
        2,
      ),
    },
    {
      path: "postcss.config.mjs",
      encoding: "utf-8",
      content: `const config = {\n  plugins: {\n    "@tailwindcss/postcss": {},\n  },\n};\n\nexport default config;\n`,
    },
    {
      path: "next.config.ts",
      encoding: "utf-8",
      content: `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.sacms.cloud" },
      { protocol: "https", hostname: "sacms.cloud" },
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "images.pexels.com" },
    ],
  },
};

export default nextConfig;
`,
    },
    {
      path: "components.json",
      encoding: "utf-8",
      content: JSON.stringify(
        {
          $schema: "https://ui.shadcn.com/schema.json",
          style: "new-york",
          rsc: true,
          tsx: true,
          tailwind: {
            config: "",
            css: "src/app/globals.css",
            baseColor: "neutral",
            cssVariables: true,
          },
          aliases: {
            components: "@/components",
            utils: "@/lib/utils",
            ui: "@/components/ui",
            lib: "@/lib",
            hooks: "@/hooks",
          },
          iconLibrary: "lucide",
        },
        null,
        2,
      ),
    },
    {
      path: "src/app/globals.css",
      encoding: "utf-8",
      content: `@import "tailwindcss";

@custom-variant dark (&:is(.dark *));

:root {
  --background: oklch(0.99 0.002 247);
  --foreground: oklch(0.16 0.015 260);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.16 0.015 260);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.16 0.015 260);
  --primary: oklch(0.42 0.14 252);
  --primary-foreground: oklch(0.985 0.002 247);
  --secondary: oklch(0.955 0.008 250);
  --secondary-foreground: oklch(0.22 0.018 260);
  --muted: oklch(0.96 0.006 250);
  --muted-foreground: oklch(0.48 0.016 255);
  --accent: oklch(0.94 0.02 250);
  --accent-foreground: oklch(0.22 0.018 260);
  --destructive: oklch(0.577 0.245 27.325);
  --destructive-foreground: oklch(0.985 0 0);
  --border: oklch(0.91 0.008 252);
  --input: oklch(0.91 0.008 252);
  --ring: oklch(0.42 0.14 252);
  --radius: 0.75rem;
}

.dark {
  --background: oklch(0.145 0.012 260);
  --foreground: oklch(0.97 0.004 247);
  --card: oklch(0.185 0.014 260);
  --card-foreground: oklch(0.97 0.004 247);
  --popover: oklch(0.185 0.014 260);
  --popover-foreground: oklch(0.97 0.004 247);
  --primary: oklch(0.68 0.15 250);
  --primary-foreground: oklch(0.14 0.015 260);
  --secondary: oklch(0.24 0.016 260);
  --secondary-foreground: oklch(0.96 0.004 247);
  --muted: oklch(0.23 0.014 260);
  --muted-foreground: oklch(0.71 0.012 255);
  --accent: oklch(0.26 0.02 255);
  --accent-foreground: oklch(0.97 0.004 247);
  --destructive: oklch(0.64 0.21 25);
  --destructive-foreground: oklch(0.985 0 0);
  --border: oklch(0.28 0.014 260);
  --input: oklch(0.28 0.014 260);
  --ring: oklch(0.68 0.15 250);
}

@theme inline {
  --font-sans: var(--font-sans-body), ui-sans-serif, system-ui, sans-serif;
  --font-display: var(--font-sans-display), var(--font-sans-body), ui-sans-serif, system-ui, sans-serif;
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground antialiased selection:bg-primary/15 selection:text-primary;
  }
}
`,
    },
    {
      path: "src/lib/utils.ts",
      encoding: "utf-8",
      content: `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`,
    },
    {
      path: "src/lib/sacms.ts",
      encoding: "utf-8",
      content: `const API_URL = (process.env.NEXT_PUBLIC_SACMS_API_URL || "https://sacms.cloud").replace(/\\/+$/, "");
const TENANT = process.env.NEXT_PUBLIC_SACMS_TENANT || "${tenantSlug}";
const API_KEY = process.env.SACMS_API_KEY;

function buildHeaders(): HeadersInit {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (API_KEY) headers.Authorization = \`Bearer \${API_KEY}\`;
  return headers;
}

// A missing model means "no content yet". A missing workspace means the site is misconfigured.
async function emptyUnlessTenantMissing<T>(res: Response, empty: T): Promise<T> {
  if (/tenant/i.test(await res.text())) throw new Error("Workspace SaCMS tidak ditemukan. Periksa NEXT_PUBLIC_SACMS_TENANT.");
  return empty;
}

export async function getCollection<T = Record<string, unknown>>(
  slug: string,
  params?: Record<string, string | number | undefined>,
): Promise<{ data: T[]; meta?: { pagination?: { page: number; pageSize: number; total: number; totalPages: number } } }> {
  const url = new URL(\`\${API_URL}/api/public/\${TENANT}/content/\${slug}\`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
  }
  const res = await fetch(url.toString(), { headers: buildHeaders(), next: { revalidate: 60 } });
  if (res.status === 404) return emptyUnlessTenantMissing(res, { data: [] });
  if (!res.ok) throw new Error(\`SaCMS menjawab HTTP \${res.status} saat membaca koleksi "\${slug}".\`);
  return res.json();
}

export async function getSingleType<T = Record<string, unknown>>(slug: string): Promise<T | null> {
  const res = await fetch(\`\${API_URL}/api/public/\${TENANT}/single/\${slug}\`, {
    headers: buildHeaders(),
    next: { revalidate: 60 },
  });
  if (res.status === 404) return emptyUnlessTenantMissing(res, null);
  if (!res.ok) throw new Error(\`SaCMS menjawab HTTP \${res.status} saat membaca Single Type "\${slug}".\`);
  const json = await res.json();
  return (json?.data ?? null) as T | null;
}

export function resolveMediaUrl(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object" && "url" in (value as Record<string, unknown>)) {
    const url = (value as Record<string, unknown>).url;
    return typeof url === "string" ? url : null;
  }
  return null;
}
`,
    },
    {
      path: "src/components/ui/button.tsx",
      encoding: "utf-8",
      content: `import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        outline: "border border-border bg-background hover:bg-accent hover:text-accent-foreground",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3 text-xs",
        lg: "h-11 rounded-lg px-6 text-base",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button ref={ref} className={cn(buttonVariants({ variant, size, className }))} {...props} />
  ),
);
Button.displayName = "Button";

export { buttonVariants };
`,
    },
    {
      path: "src/components/ui/card.tsx",
      encoding: "utf-8",
      content: `import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-xl border border-border bg-card text-card-foreground shadow-sm", className)}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col space-y-1.5 p-6", className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("font-display text-lg font-semibold leading-tight tracking-tight", className)} {...props} />;
}

export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-6 pt-0", className)} {...props} />;
}
`,
    },
    {
      path: "src/components/ui/badge.tsx",
      encoding: "utf-8",
      content: `import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "border-border text-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}
`,
    },
    {
      path: "src/app/layout.tsx",
      encoding: "utf-8",
      content: `import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const bodyFont = Inter({ subsets: ["latin"], variable: "--font-sans-body" });
const displayFont = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-sans-display" });

export const metadata: Metadata = {
  title: "${tenantSlug} — Powered by SaCMS",
  description: "Modern headless CMS website built with Next.js, Tailwind CSS, and shadcn/ui.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={\`\${bodyFont.variable} \${displayFont.variable}\`}>
      <body className="min-h-screen font-sans bg-background text-foreground">{children}</body>
    </html>
  );
}
`,
    },
    {
      path: "src/app/page.tsx",
      encoding: "utf-8",
      content: `import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-8 px-6 py-20">
      <div className="space-y-4">
        <Badge variant="secondary">SaCMS Starter Ready</Badge>
        <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">
          Siap Membangun Website Profesional
        </h1>
        <p className="max-w-2xl text-lg text-muted-foreground">
          Workspace ini sudah dilengkapi Next.js 16, TypeScript, Tailwind CSS v4, shadcn/ui, Lucide icons, dan client SaCMS.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Design System</CardTitle>
            <CardDescription>Token OKLCH Light/Dark &amp; next/font siap dikustomisasi.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">Ubah warna &amp; tipografi sesuai identitas brand.</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>CMS Terhubung</CardTitle>
            <CardDescription>Helper getCollection &amp; getSingleType siap pakai.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">Semua konten dan media diambil langsung dari SaCMS.</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Siap Produksi</CardTitle>
            <CardDescription>Verifikasi otomatis sebelum rilis ke hosting.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">Gunakan apply_preview_changes untuk membangun halaman penuh.</CardContent>
        </Card>
      </div>
    </main>
  );
}
`,
    },
    {
      path: "src/app/not-found.tsx",
      encoding: "utf-8",
      content: `import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="font-display text-3xl font-bold tracking-tight">Halaman Tidak Ditemukan</h1>
      <p className="text-muted-foreground">Halaman yang Anda cari tidak tersedia atau telah dipindahkan.</p>
      <Link href="/" className={buttonVariants({ variant: "default" })}>Kembali ke Beranda</Link>
    </main>
  );
}
`,
    },
  ]
}
