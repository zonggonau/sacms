import { NextRequest, NextResponse } from "next/server"
import { createHash } from "crypto"
import sharp from "sharp"
import { getRedis } from "@/lib/redis"
import { assertPublicUrl, safeFetch, SsrfError } from "@/lib/safe-url"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { getClientIp } from "@/lib/client-ip"

const MAX_DIMENSION = 2048
const MAX_SOURCE_BYTES = 10 * 1024 * 1024 // 10 MB
const MAX_REDIS_CACHE_BYTES = 512 * 1024 // 512 KB

/**
 * Image Transformation API
 * Usage: /api/media/transform?url=<encoded_url>&w=300&h=300&q=80
 */
export async function GET(request: NextRequest) {
  const ip = getClientIp(request)
  const rl = await rateLimit(`media:transform:${ip}`, RATE_LIMITS.publicApi)
  if (!rl.success) {
    return new NextResponse("Rate limit exceeded", { status: 429 })
  }

  const { searchParams } = new URL(request.url)

  const imageUrl = searchParams.get("url")
  const rawWidth = parseInt(searchParams.get("w") || "0", 10)
  const rawHeight = parseInt(searchParams.get("h") || "0", 10)
  const rawQuality = parseInt(searchParams.get("q") || "80", 10)

  const width = Number.isFinite(rawWidth) ? Math.min(MAX_DIMENSION, Math.max(0, rawWidth)) : 0
  const height = Number.isFinite(rawHeight) ? Math.min(MAX_DIMENSION, Math.max(0, rawHeight)) : 0
  const quality = Number.isFinite(rawQuality) ? Math.min(95, Math.max(10, rawQuality)) : 80

  if (!imageUrl) {
    return new NextResponse("Missing image URL", { status: 400 })
  }

  // SSRF guard: only fetch plain http(s) URLs that resolve to a public address.
  let safeUrl: URL
  try {
    safeUrl = await assertPublicUrl(imageUrl, { allowHttp: true })
  } catch (e) {
    return new NextResponse(
      e instanceof SsrfError ? e.message : "Invalid image URL",
      { status: 400 },
    )
  }
  const fetchUrl = safeUrl.toString()

  const urlHash = createHash("sha256").update(fetchUrl).digest("hex")
  const cacheKey = `img_transform:v2:${urlHash}:w${width}:h${height}:q${quality}`
  const redis = getRedis()

  // 1. Try to serve from Redis cache
  if (redis) {
    const cachedB64 = await redis.get<string>(cacheKey).catch(() => null)
    if (cachedB64) {
      const cachedBuffer = Buffer.from(cachedB64, "base64")
      return new NextResponse(cachedBuffer as unknown as BodyInit, {
        headers: {
          "Content-Type": "image/webp",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=31536000, immutable",
          "X-Cache": "HIT",
        },
      })
    }
  }

  try {
    // 2. Fetch original image using DNS-pinned safeFetch (closes DNS rebinding TOCTOU)
    const response = await safeFetch(fetchUrl, {
      allowHttp: true,
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return new NextResponse("Failed to fetch original image", { status: 502 })

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase()
    if (!contentType.startsWith("image/") || contentType.includes("svg")) {
      return new NextResponse("Unsupported image format", { status: 400 })
    }

    const declaredLength = parseInt(response.headers.get("content-length") || "0", 10)
    if (Number.isFinite(declaredLength) && declaredLength > MAX_SOURCE_BYTES) {
      return new NextResponse("Source image exceeds maximum allowed size", { status: 413 })
    }

    const arrayBuffer = await response.arrayBuffer()
    if (arrayBuffer.byteLength > MAX_SOURCE_BYTES) {
      return new NextResponse("Source image exceeds maximum allowed size", { status: 413 })
    }
    const inputBuffer = Buffer.from(arrayBuffer)

    // 3. Process with Sharp (pixel-flood / decompression bomb guard)
    let transformer = sharp(inputBuffer, { limitInputPixels: 25_000_000 })

    if (width > 0 || height > 0) {
      transformer = transformer.resize({
        width: width > 0 ? width : undefined,
        height: height > 0 ? height : undefined,
        fit: "cover",
        withoutEnlargement: true,
      })
    }

    const outputBuffer = await transformer.webp({ quality }).toBuffer()

    // 4. Save to cache (TTL 7 days) only when output fits safely within cache budget
    if (redis && outputBuffer.byteLength <= MAX_REDIS_CACHE_BYTES) {
      const base64Output = outputBuffer.toString("base64")
      await redis.setex(cacheKey, 60 * 60 * 24 * 7, base64Output).catch(() => {})
    }

    // 5. Return response
    return new NextResponse(outputBuffer as unknown as BodyInit, {
      headers: {
        "Content-Type": "image/webp",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Cache": "MISS",
      },
    })
  } catch (error: any) {
    console.error("[Image Transform] Error:", error?.message || error)
    return new NextResponse("Image transformation failed", { status: 500 })
  }
}
