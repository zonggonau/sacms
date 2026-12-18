import type { Prisma, PrismaClient } from "@prisma/client"
import { DEFAULT_AUTHENTICATED_PERMISSIONS, DEFAULT_PUBLIC_PERMISSIONS, SYSTEM_ROLES, ensureSystemRoles, invalidatePermissionCache, type ContentAction } from "@/lib/permissions-engine"

// Whether visitors may read a Content Type's published entries.
// "private" denies find/findOne to anonymous visitors (Public). Signed-in
// members (Authenticated) can read ONLY the entries they created themselves,
// since anyone can register as a member. Server-side API tokens can read it. A form that
// writes into it still works, because sites submit with a server-side token.

/** Content Types that receive visitor submissions (registration, complaint,
 *  contact, booking forms). Treated as private unless the schema says otherwise. */
const SUBMISSION_INBOX = /(pendaftaran|pengaduan|kontak|hubungi|pesan-masuk|submission|inquiry|enquiry|registration|reservasi|booking|complaint|contact|feedback-form|janji|appointment|lamaran|application)/i

export function isSubmissionInbox(slug: string) {
  return SUBMISSION_INBOX.test(slug)
}

export type PublicAccess = "public" | "private"

/** The access a schema model asks for: its own `publicAccess`, else private for a submission inbox. */
export function resolvePublicAccess(model: { slug: string; publicAccess?: unknown }): PublicAccess {
  if (model.publicAccess === "public" || model.publicAccess === "private") return model.publicAccess
  return isSubmissionInbox(model.slug) ? "private" : "public"
}

type Client = PrismaClient | Prisma.TransactionClient

/**
 * Sets read access for the system roles per Content Type. Once a role has any
 * permission row, its built-in defaults stop applying, so the defaults are
 * written as "*" rows first; otherwise closing one type would close them all.
 */
export async function setPublicReadAccess(client: Client, tenantId: string, rules: { slug: string; access: PublicAccess }[]) {
  if (!rules.length) return
  await ensureSystemRoles(tenantId, client as PrismaClient)
  await setRoleReadAccess(client, tenantId, SYSTEM_ROLES.PUBLIC, DEFAULT_PUBLIC_PERMISSIONS, rules)
  await setRoleReadAccess(client, tenantId, SYSTEM_ROLES.AUTHENTICATED, DEFAULT_AUTHENTICATED_PERMISSIONS, rules)
}

async function setRoleReadAccess(client: Client, tenantId: string, roleSlug: string, defaults: Record<ContentAction, boolean>, rules: { slug: string; access: PublicAccess }[]) {
  const role = await client.memberRole.findFirst({ where: { tenantId, slug: roleSlug }, include: { permissions: true } })
  if (!role) return
  const has = (slug: string, action: string) => role.permissions.find((p) => p.contentTypeSlug === slug && p.action === action)
  const writes: { contentTypeSlug: string; action: ContentAction; granted: boolean; conditions?: { owner: boolean } }[] = []
  const ownRead = roleSlug === SYSTEM_ROLES.AUTHENTICATED
  for (const { slug, access } of rules) {
    for (const action of ["find", "findOne"] as const) {
      const current = has(slug, action)
      if (access === "private" && ownRead) {
        if (current?.granted && (current.conditions as { owner?: unknown } | null)?.owner === true) continue
        writes.push({ contentTypeSlug: slug, action, granted: true, conditions: { owner: true } })
        continue
      }
      const granted = access === "public"
      const limited = (current?.conditions as { owner?: unknown } | null)?.owner === true
      // A public type with no row of its own already follows "*"; leave it alone.
      if (current ? current.granted === granted && !limited : granted) continue
      writes.push({ contentTypeSlug: slug, action, granted, ...(limited ? { conditions: { owner: false } } : {}) })
    }
  }
  if (!writes.length) return
  if (role.permissions.length === 0) {
    for (const [action, granted] of Object.entries(defaults)) writes.unshift({ contentTypeSlug: "*", action: action as ContentAction, granted })
  }
  for (const w of writes) {
    await client.memberRolePermission.upsert({
      where: { memberRoleId_contentTypeSlug_action: { memberRoleId: role.id, contentTypeSlug: w.contentTypeSlug, action: w.action } },
      create: { memberRoleId: role.id, ...w },
      update: { granted: w.granted, ...(w.conditions ? { conditions: w.conditions } : {}) },
    })
  }
  await invalidatePermissionCache(tenantId, roleSlug)
}
