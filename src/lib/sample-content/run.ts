/**
 * Runs a SamplePlan through an injected writer, so the same loop serves the
 * workspace (createContentEntry, single-type upsert) and the Global demo
 * workspace (saveDemoContentEntry, updateDemoSingleTypeEntry). A ledger records
 * which ids each batch created, so a finished batch is never written twice and
 * a stopped one can be resumed or cleaned up.
 *
 * Failures are isolated per Content Type: a write that fails stops only that
 * type. Types that do not depend on it are still seeded, and types that depend
 * on it are skipped with the reason. Re-running the same batch writes only what
 * is still missing.
 */
import { sampleEntryData } from "./values"
import type { SamplePlan, SampleSchema, PlanIssue, PlanStep } from "./plan"

export interface EntryWriter {
  /** Create one collection entry. */
  create(contentTypeSlug: string, data: Record<string, unknown>): Promise<WriteResult>
  /** Write a Single Type's content. */
  upsertSingle(singleTypeSlug: string, data: Record<string, unknown>): Promise<WriteResult>
  /** Ids of entries already in this workspace or demo for a Content Type, used as relation targets. */
  existingIds(contentTypeSlug: string): Promise<string[]>
}

export type WriteResult = { ok: true; id: string } | { ok: false; message: string }

export interface SeedFailure {
  contentType: string
  message: string
}

export interface SeedRecord {
  batchKey: string
  createdAt: string
  complete: boolean
  /**
   * Ids written by this batch. A Content Type's key is its slug; a Single
   * Type's key is `single:<slug>`, because its id is an assignment id.
   */
  ids: Record<string, string[]>
  error?: SeedFailure
  failures?: SeedFailure[]
  cleared?: boolean
}

export interface SeedLedger {
  load(key: string): Promise<SeedRecord | null>
  save(key: string, record: SeedRecord): Promise<void>
}

export interface SeedResult {
  ok: boolean
  alreadySeeded: boolean
  batchKey: string
  created: number
  ids: Record<string, string[]>
  /** The first failure, kept for callers that report a single error. */
  error?: SeedFailure
  /** Every Content Type whose write failed, each with its own message. */
  failures: SeedFailure[]
  /** Planned Content Types left out: the plan's own skips, plus those skipped because a type they depend on failed. */
  skipped: PlanIssue[]
  unfillable: PlanIssue[]
}

export const singleKey = (slug: string) => `single:${slug}`

export async function runSamplePlan(input: {
  schema: SampleSchema
  plan: SamplePlan
  writer: EntryWriter
  ledger: SeedLedger
  /** Unique per workspace and batch, e.g. `sample-batch:<tenantId>:<batchKey>`. */
  ledgerKey: string
  /** Optional uploaded media IDs to attach to `media` / `mediaMultiple` fields. */
  mediaIds?: string[]
}): Promise<SeedResult> {
  const { schema, plan, writer, ledger, ledgerKey, mediaIds } = input

  const previous = await ledger.load(ledgerKey)
  if (previous?.complete && !previous.cleared) {
    return { batchKey: plan.batchKey, skipped: plan.skipped, unfillable: plan.unfillable, ok: true, alreadySeeded: true, created: 0, ids: previous.ids, failures: [] }
  }

  // A cleared batch starts fresh rather than carrying over already-deleted entry ids.
  const ids: Record<string, string[]> = previous?.cleared ? {} : { ...(previous?.ids ?? {}) }
  const createdAt = previous?.cleared ? new Date().toISOString() : (previous?.createdAt ?? new Date().toISOString())
  let created = 0
  const failures: SeedFailure[] = []
  const failedTypes = new Set<string>()
  const skippedAfterFailure: PlanIssue[] = []

  const existingCache = new Map<string, string[]>()
  const existingFor = async (slug: string): Promise<string[]> => {
    if (!existingCache.has(slug)) existingCache.set(slug, await writer.existingIds(slug))
    return existingCache.get(slug)!
  }
  // Written in this batch first, then whatever the workspace already had.
  const relationIdsFor = (target: string): string[] =>
    ids[target]?.length ? ids[target] : (existingCache.get(target) ?? [])

  const modelFor = (step: PlanStep) =>
    step.kind === "single"
      ? (schema.singleTypes ?? []).find((m) => m.slug === step.contentType)
      : schema.contentTypes.find((m) => m.slug === step.contentType)

  const save = (complete: boolean) =>
    ledger.save(ledgerKey, {
      batchKey: plan.batchKey,
      createdAt,
      complete,
      cleared: false,
      ids,
      ...(failures.length ? { error: failures[0], failures } : {}),
    })

  for (const step of plan.steps) {
    const model = modelFor(step)
    if (!model) continue
    const key = step.kind === "single" ? singleKey(step.contentType) : step.contentType

    const blockedBy = step.dependsOn.find((dep) => failedTypes.has(dep))
    if (blockedBy) {
      failedTypes.add(step.contentType)
      skippedAfterFailure.push({ contentType: step.contentType, reason: `relasi ke "${blockedBy}" gagal ditulis; dilewati` })
      continue
    }

    for (const dep of step.dependsOn) {
      if (!ids[dep]?.length) await existingFor(dep)
    }
    for (const field of model.fields) {
      if (field.type === "relation" && field.relationSlug && !step.dependsOn.includes(field.relationSlug)) {
        await existingFor(field.relationSlug)
      }
    }

    // Entries an earlier run already wrote for this type count toward the target, so a resumed batch only writes the rest.
    const alreadyWritten = ids[key]?.length ?? 0
    const stepIds: string[] = []
    let stepFailure: SeedFailure | undefined
    for (let index = alreadyWritten; index < step.count; index++) {
      const data = sampleEntryData(model, step.fields, {
        index,
        contentTypeName: model.name,
        relationIds: relationIdsFor,
        mediaIds,
        schema,
      })
      const result = step.kind === "single"
        ? await writer.upsertSingle(step.contentType, data)
        : await writer.create(step.contentType, data)
      if (!result.ok) {
        stepFailure = { contentType: step.contentType, message: result.message }
        break
      }
      stepIds.push(result.id)
      created++
    }
    ids[key] = [...(ids[key] ?? []), ...stepIds]
    if (stepFailure) {
      failures.push(stepFailure)
      failedTypes.add(step.contentType)
    }
    await save(false)
  }

  const complete = failures.length === 0 && skippedAfterFailure.length === 0
  await save(complete)
  return {
    batchKey: plan.batchKey,
    ok: failures.length === 0,
    alreadySeeded: false,
    created,
    ids,
    ...(failures.length ? { error: failures[0] } : {}),
    failures,
    skipped: [...plan.skipped, ...skippedAfterFailure],
    unfillable: plan.unfillable,
  }
}

/**
 * Content Types that receive visitor submissions (contact messages, newsletter
 * sign-ups, leads). Their sample rows are placeholders for a form's inbox, and
 * the public API serves PUBLISHED rows without a token, so the seed never
 * publishes them: they stay DRAFT even when PUBLISHED was requested.
 */
const FORM_SINK_TOKENS = new Set([
  "pesan", "message", "messages", "kontak", "contact", "newsletter", "langganan",
  "subscriber", "subscribers", "pelanggan", "submission", "submissions", "kiriman",
  "inquiry", "inquiries", "lead", "leads", "formulir", "form",
])

export function isFormSinkSlug(slug: string): boolean {
  return slug.toLowerCase().split(/[-_]/).some((token) => FORM_SINK_TOKENS.has(token))
}
