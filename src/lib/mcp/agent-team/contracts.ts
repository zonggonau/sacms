import { z } from "zod"
import type { AgentTeamRole } from "./types"

export const PmHandoffSchema = z.object({
  systemGoal: z.string().min(1).max(1000),
  sitemap: z
    .array(
      z.object({
        route: z.string().min(1),
        purpose: z.string().min(1),
      }),
    )
    .min(1),
  acceptanceCriteria: z.array(z.string().min(1)).min(1),
  notes: z.string().max(2000).optional(),
})

export const ArchitectHandoffSchema = z.object({
  contentTypes: z.array(z.string().min(1)).default([]),
  singleTypes: z.array(z.string().min(1)).default([]),
  components: z.array(z.string().min(1)).default([]),
  templateSlug: z.string().optional(),
  schemaNotes: z.string().max(2000).optional(),
})

export const DesignerHandoffSchema = z.object({
  presetId: z.string().min(1).max(80),
  fontDisplay: z.string().min(1).max(80),
  fontBody: z.string().min(1).max(80),
  primaryHex: z.string().min(3).max(20),
  homepageSections: z.array(z.string().min(1)).min(3).max(12),
  notes: z.string().max(2000).optional(),
})

export const ContentHandoffSchema = z.object({
  entriesSeeded: z.number().int().min(0),
  mediaIds: z.array(z.string()).default([]),
  siteSettingsUpdated: z.boolean().default(true),
  seoChecked: z.boolean().default(true),
  notes: z.string().max(2000).optional(),
})

export const BackendHandoffSchema = z.object({
  verifiedEndpoints: z.array(z.string()).default([]),
  envVarsReady: z.array(z.string()).default([]),
  webhooksConfigured: z.array(z.string()).default([]),
  notes: z.string().max(2000).optional(),
})

export const FrontendHandoffSchema = z.object({
  routesImplemented: z.array(z.string().min(1)).min(1),
  componentsCreated: z.array(z.string()).default([]),
  previewUrl: z.string().optional(),
  notes: z.string().max(2000).optional(),
})

export const QaIssueSchema = z.object({
  targetRole: z.enum(["frontend", "content", "backend", "architect"]),
  severity: z.enum(["critical", "high", "medium", "low"]),
  summary: z.string().min(1).max(500),
})

export const QaHandoffSchema = z
  .object({
    status: z.enum(["PASS", "FAIL"]),
    visualClean: z.boolean(),
    buildPassed: z.boolean().default(true),
    qualityGrade: z.string().max(10).optional(),
    securityChecksPassed: z.boolean().default(true),
    issues: z.array(QaIssueSchema).default([]),
    notes: z.string().max(2000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.status === "PASS") {
      if (!data.visualClean) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["visualClean"],
          message: "QA status PASS requires visualClean=true.",
        })
      }
      if (!data.buildPassed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["buildPassed"],
          message: "QA status PASS requires buildPassed=true.",
        })
      }
      if (!data.securityChecksPassed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["securityChecksPassed"],
          message: "QA status PASS requires securityChecksPassed=true.",
        })
      }
      if (data.issues.some((i) => i.severity === "critical")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["issues"],
          message: "QA status PASS cannot contain critical issues.",
        })
      }
    }
    if (data.status === "FAIL" && data.issues.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["issues"],
        message: "QA status FAIL must include at least one issue with targetRole.",
      })
    }
  })

export const DevOpsHandoffSchema = z.object({
  liveUrl: z.string().min(1).max(500),
  deploymentId: z.string().max(200).optional(),
  releaseVersion: z.string().max(60).optional(),
  verifiedHttpOk: z.boolean().default(true),
  notes: z.string().max(2000).optional(),
})

const ROLE_HANDOFF_SCHEMAS: Record<AgentTeamRole, z.ZodTypeAny> = {
  pm: PmHandoffSchema,
  architect: ArchitectHandoffSchema,
  designer: DesignerHandoffSchema,
  content: ContentHandoffSchema,
  backend: BackendHandoffSchema,
  frontend: FrontendHandoffSchema,
  qa: QaHandoffSchema,
  devops: DevOpsHandoffSchema,
}

export type QaHandoff = z.infer<typeof QaHandoffSchema>

export function validateRoleHandoff(
  role: AgentTeamRole,
  payload: unknown,
): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  const schema = ROLE_HANDOFF_SCHEMAS[role]
  const parsed = schema.safeParse(payload)
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join(".") || "handoff"}: ${i.message}`)
      .join("; ")
    return { ok: false, error: `Invalid handoff for role "${role}": ${details}` }
  }
  return { ok: true, data: parsed.data as Record<string, unknown> }
}
