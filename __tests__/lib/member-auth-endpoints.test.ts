import { existsSync, readFileSync } from "fs"
import { join } from "path"
import { describe, expect, it } from "vitest"
import { MEMBER_AUTH_ENDPOINTS, findMemberAuthEndpoint, matchMemberAuthEndpoint, memberAuthId } from "@/lib/api/member-auth-endpoints"
import { buildOpenApiSpec } from "@/lib/openapi-generator"

describe("member auth endpoint list", () => {
  it("names only real routes that the OpenAPI document also describes", () => {
    const spec = buildOpenApiSpec({ tenantName: "A", tenantSlug: "a", apiOrigin: "https://x.test", contentTypes: [], singleTypes: [] }) as { paths: Record<string, Record<string, unknown>> }
    for (const { method, path } of MEMBER_AUTH_ENDPOINTS) {
      const file = join(process.cwd(), "src/app/api/public/[tenant]/auth", path, "route.ts")
      expect(existsSync(file), path).toBe(true)
      expect(readFileSync(file, "utf8")).toMatch(new RegExp(`export async function ${method}\\b`))
      expect(spec.paths[`/auth/${path}`]?.[method.toLowerCase()], `${method} ${path}`).toBeDefined()
    }
    expect(new Set(MEMBER_AUTH_ENDPOINTS.map(memberAuthId)).size).toBe(MEMBER_AUTH_ENDPOINTS.length)
  })

  it("matches typed URLs for this workspace only", () => {
    expect(matchMemberAuthEndpoint("PATCH", "/api/public/acme/auth/me/?x=1", "acme")?.auth).toBe("member")
    expect(matchMemberAuthEndpoint("GET", "/api/public/lain/auth/me", "acme")).toBeUndefined()
    expect(matchMemberAuthEndpoint("GET", "/api/public/acme/content/auth", "acme")).toBeUndefined()
    expect(findMemberAuthEndpoint("GET|https://jahat.test")).toBeUndefined()
  })
})
