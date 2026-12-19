import { ImageResponse } from "next/og"
import { SACMS_ICON_WHITE_PNG_BASE64 } from "@/lib/brand-assets"
import { DEFAULT_CMS_LANDING_JSON } from "@/app/(system)/admin/cms/default-cms-landing"

export const runtime = "nodejs"
export const alt = "SaCMS: Smart Content Management System"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

export default async function Image() {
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
        <div style={{ display: "flex", fontSize: "66px", fontWeight: 700, lineHeight: 1.12, letterSpacing: "-2px", maxWidth: "1000px" }}>
          {DEFAULT_CMS_LANDING_JSON.hero.headline}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "26px", color: "#b5b5b5" }}>
          <span>Dibuat di Nabire, Papua Tengah</span>
          <span>sacms.cloud</span>
        </div>
      </div>
    ),
    { ...size },
  )
}
