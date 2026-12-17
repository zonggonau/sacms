import { NextRequest, NextResponse } from "next/server"
import { resolveWithinBase, SsrfError } from "@/lib/safe-url"
import { buildMediaResponse } from "@/lib/media-http"
import { db } from "@/lib/database"
import fs from "fs"
import path from "path"

/**
 * Live-serves locally-stored media at the exact `/upload/<tenant>/...` URL
 * every local upload's `url`/`thumbnailUrl` already points to (see
 * uploadToLocal() in lib/r2.ts) — WITHOUT this route, that path was left to
 * Next.js's standalone production server's built-in `public/` static file
 * handler.
 *
 * The problem: that built-in handler resolves against a list of public
 * files it computes once when the server process starts, not a live
 * filesystem check on every request. A file written to `public/upload/...`
 * *after* the server has already booted (i.e. every single upload, since
 * uploads always happen against an already-running server) is invisible to
 * that list — the request falls through to the App Router, which renders
 * its own not-found page (confirmed in production: the response carries
 * Next's `Vary: rsc, next-router-state-tree, ...` headers, not a plain
 * static 404). The file really is sitting on disk the whole time; it just
 * takes the *next* deploy — a fresh server boot, which rescans the
 * Docker-volume-persisted upload directory — for it to become visible.
 * That exactly matches the reported symptom: "upload succeeds, thumbnail
 * shows broken, starts working after the next deploy."
 *
 * Next.js always prefers an actual route over a public static file when
 * both would match the same path, so simply having this route here is
 * enough to take over `/upload/*` and make every request check disk live,
 * fixing new AND previously-uploaded (already broken) files alike — no
 * database migration needed, since their stored `url` already points here.
 *
 * Deliberately unauthenticated: local disk is the fallback storage tier when
 * MinIO isn't configured at all, and is meant to behave like a public bucket
 * (the same visibility a real MinIO bucket with a public URL would have) —
 * not like the tenant-membership-gated `/api/media/serve` fallback, which
 * exists for a different case (MinIO configured without a public URL).
 */
export async function GET(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await context.params
  if (!segments || segments.length === 0) {
    return new NextResponse("Not found", { status: 404 })
  }

  const base = path.join(process.cwd(), "public", "upload")
  let fullPath: string
  try {
    fullPath = resolveWithinBase(base, ...segments)
  } catch (e) {
    if (e instanceof SsrfError) return new NextResponse("Invalid path", { status: 400 })
    throw e
  }

  // Respect tenant suspension for tenant-scoped local uploads
  const tenantSlug = segments[0]
  if (tenantSlug && tenantSlug !== "global" && tenantSlug !== "avatars") {
    const tenant = await db.tenant.findUnique({
      where: { slug: tenantSlug },
      select: { status: true },
    }).catch(() => null)
    if (tenant?.status === "suspended") {
      return new NextResponse("Not found", { status: 404 })
    }
  }

  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    return new NextResponse("Not found", { status: 404 })
  }

  const buffer = fs.readFileSync(fullPath)
  return buildMediaResponse(req, buffer, fullPath, undefined, "public, max-age=31536000, immutable")
}
