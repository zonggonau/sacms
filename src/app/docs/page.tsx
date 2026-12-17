import type { Metadata } from "next"
import { DocsClient } from "./docs-client"
import { WORKSPACE_MCP_TOOLS, WORKSPACE_MCP_VERSION } from "./workspace-mcp-catalog"
import { getSiteUrl, SEO_CONFIG, generateDocsJsonLd } from "@/lib/seo"

const siteUrl = getSiteUrl()
const docsUrl = `${siteUrl}/docs`

export const metadata: Metadata = {
  title: { absolute: "Dokumentasi Workspace MCP, REST API & GraphQL — SaCMS" },
  description:
    `Panduan lengkap Dual MCP Server v${WORKSPACE_MCP_VERSION} (${WORKSPACE_MCP_TOOLS.length} Workspace Tools, Live Sandbox Preview, OAuth 2.1 PKCE, Tool Profiles), REST API (?locale=), Dynamic GraphQL, dan TypeScript SDK untuk Antigravity, Cursor, VS Code Copilot, Claude, dan ChatGPT.`,
  keywords: [
    "SaCMS Documentation",
    "Headless CMS API",
    "Model Context Protocol",
    "MCP Server",
    "Dynamic GraphQL",
    "REST API Strapi Alternative",
    "Headless CMS REST & GraphQL API",
    "Multi-Tenant API"
  ],
  alternates: {
    canonical: docsUrl,
  },
  openGraph: {
    title: "API & Model Context Protocol (MCP) Documentation — SaCMS",
    description:
      "Dokumentasi lengkap REST API, Dynamic GraphQL, TypeScript SDK, dan MCP Server untuk integrasi AI coding assistants dan frontend modern.",
    url: docsUrl,
    siteName: "SaCMS — Smart Content Management System",
    type: "article",
    images: [
      {
        url: `${siteUrl}/og-image.png`,
        width: 1200,
        height: 630,
        alt: "SaCMS API & MCP Documentation",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "API & Model Context Protocol (MCP) Documentation — SaCMS",
    description:
      "Dokumentasi lengkap REST API, Dynamic GraphQL, TypeScript SDK, dan MCP Server untuk AI coding assistant.",
    images: [`${siteUrl}/og-image.png`],
    creator: SEO_CONFIG.social.twitter,
  },
}

export default function DocsPage() {
  const docsJsonLd = generateDocsJsonLd()

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(docsJsonLd).replace(/</g, "\\u003c") }}
      />
      <DocsClient />
    </>
  )
}
