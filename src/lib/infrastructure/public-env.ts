// Every bundler only exposes its own prefix to browser code.
const PUBLIC_PREFIXES = ["NEXT_PUBLIC_", "VITE_", "PUBLIC_", "NUXT_PUBLIC_", "GATSBY_"]

export const isPublicEnvName = (key: string) => PUBLIC_PREFIXES.some((prefix) => key.startsWith(prefix))

/** The API URL and workspace slug under each framework's public prefix. Neither is a secret. */
export function publicSacmsEnv(apiOrigin: string, tenantSlug: string): Record<string, string> {
  const url = apiOrigin.replace(/\/$/, "")
  return Object.fromEntries(PUBLIC_PREFIXES.flatMap((p) => [[`${p}SACMS_API_URL`, url], [`${p}SACMS_TENANT`, tenantSlug]]))
}
