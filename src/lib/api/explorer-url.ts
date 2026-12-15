export function resolveExplorerUrl(endpoint: string, origin: string, tenant: string): URL | null {
  try {
    const trimmed = endpoint.trim()
    // Reject encoded dot-segments, encoded slashes, and backslashes that reverse proxies
    // might normalize differently from WHATWG URL parsing.
    if (/(?:%2e|%2f|%5c|\\)/i.test(trimmed)) {
      return null
    }
    const url = new URL(trimmed, origin)
    const encodedTenant = encodeURIComponent(tenant)
    const prefix = `/api/public/${encodedTenant}/`
    if (url.origin !== origin || url.username || url.password || !url.pathname.startsWith(prefix)) {
      return null
    }
    const decodedPath = decodeURIComponent(url.pathname)
    if (
      !decodedPath.startsWith(`/api/public/${tenant}/`) ||
      decodedPath.split("/").some((segment) => segment === "..")
    ) {
      return null
    }
    return url
  } catch {
    return null
  }
}
