import { S3Client } from "@aws-sdk/client-s3"
import { createHash } from "crypto"

const MAX_CACHED_CLIENTS = 50
const s3ClientPool = new Map<string, S3Client>()

/**
 * S3 client for any S3-compatible backend: MinIO on our own infrastructure, or Cloudflare R2.
 *
 * `forcePathStyle` is required for MinIO. Without it the SDK addresses buckets
 * virtual-hosted style — `https://<bucket>.media-acme.sacms.cloud/...` — a hostname
 * our DNS records and Caddyfile never serve, so every upload would fail.
 * R2 accepts path-style requests as well.
 *
 * Clients are pooled by hashed credentials+endpoint+region (bounded LRU) so we don't
 * leak HTTP agent sockets across requests.
 */
/**
 * Create a one-off S3 client that is NOT stored in the shared LRU pool.
 * Use for connection tests with user-supplied credentials so probing cannot
 * evict active workspace clients, and call `client.destroy()` in a `finally` block.
 */
export function createEphemeralS3Client(
  endpoint: string,
  accessKeyId: string,
  secretAccessKey: string,
  region = "auto",
): S3Client {
  return new S3Client({
    region,
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  })
}

export function createS3Client(
  endpoint: string,
  accessKeyId: string,
  secretAccessKey: string,
  region = "auto",
): S3Client {
  const poolKey = createHash("sha256")
    .update(`${endpoint}\0${region}\0${accessKeyId}\0${secretAccessKey}`)
    .digest("hex")

  const existing = s3ClientPool.get(poolKey)
  if (existing) {
    // Refresh insertion order for LRU eviction
    s3ClientPool.delete(poolKey)
    s3ClientPool.set(poolKey, existing)
    return existing
  }

  const client = createEphemeralS3Client(endpoint, accessKeyId, secretAccessKey, region)

  if (s3ClientPool.size >= MAX_CACHED_CLIENTS) {
    const oldestKey = s3ClientPool.keys().next().value
    if (oldestKey) {
      // Evict without calling destroy() synchronously so any in-flight requests
      // sharing the evicted client finish cleanly before GC collects idle sockets.
      s3ClientPool.delete(oldestKey)
    }
  }

  s3ClientPool.set(poolKey, client)
  return client
}
