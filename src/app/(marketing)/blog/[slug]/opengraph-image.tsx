import { ImageResponse } from "next/og"
import { getLandingData } from "@/lib/public-api"
import { type BlogPost } from "@/components/blog/blog-explorer"
import { SACMS_ICON_WHITE_PNG_BASE64 } from "@/lib/brand-assets"

export const runtime = "nodejs"
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = "image/png"

export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  let title = "Blog SaCMS"
  let author = "Tim SaCMS"
  let date = ""

  try {
    const data = await getLandingData()
    const blogs: BlogPost[] = data.blogs || []
    const post = blogs.find(
      (b) => (b.slug || b.id || b.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")) === slug
    )
    if (post) {
      title = post.title
      author = post.author || "Tim SaCMS"
      date = post.date || ""
    }
  } catch (e) {
    console.error("Error generating OG image for blog post:", e)
  }

  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#111111",
          color: "#ffffff",
          padding: "72px",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          {/* next/og's Satori renderer needs a plain <img>, not next/image */}
          <img src={SACMS_ICON_WHITE_PNG_BASE64} width={60} height={60} alt="SaCMS" />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: "44px", fontWeight: 700, lineHeight: 1 }}>SaCMS</span>
            <span style={{ fontSize: "22px", color: "#b5b5b5" }}>Smart CMS</span>
          </div>
        </div>
        <div style={{ display: "flex", fontSize: title.length > 60 ? "52px" : "64px", fontWeight: 700, lineHeight: 1.12, letterSpacing: "-2px", maxWidth: "1000px" }}>
          {title}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "26px", color: "#b5b5b5" }}>
          <span>{[author, date].filter(Boolean).join(", ")}</span>
          <span>sacms.cloud/blog</span>
        </div>
      </div>
    ),
    { ...size },
  )
}
