import { z } from "zod"

const path = z.string().max(1500).regex(/^\/(?!\/)[^\\#\s]*$/, "Expected a same-site path beginning with /")

// A plain path must answer 2xx. Name the status for a route that is meant to
// answer something else, such as a deliberate 404 or a redirect.
export const previewRoutePaths = z.array(z.union([path, z.object({ path, expectStatus: z.number().int().min(100).max(599) })])).min(1).max(10)

export type PreviewRoutePath = z.infer<typeof previewRoutePaths>[number]

export const toRouteCheck = (route: PreviewRoutePath): { path: string; expectStatus?: number } =>
  typeof route === "string" ? { path: route } : route
