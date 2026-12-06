import { db } from "@/lib/database"

export interface AuditLogParams {
  tenantId?: string
  userId?: string
  action: string
  entity: string
  entityId?: string
  data?: Record<string, unknown>
  ipAddress?: string
  userAgent?: string
}

/**
 * Write an audit log entry. Fire-and-forget — never blocks the caller.
 */
export function logAudit(params: AuditLogParams): void {
  db.auditLog
    .create({
      data: {
        tenantId: params.tenantId ?? null,
        userId: params.userId ?? null,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId ?? null,
        data: (params.data as any) ?? undefined,
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent ?? null,
      },
    })
    .catch((err) => {
      console.error("Failed to write audit log:", err)
    })
}

/** Standard audit actions */
export const AuditAction = {
  // Auth
  LOGIN: "auth.login",
  REGISTER: "auth.register",
  LOGOUT: "auth.logout",

  // Content
  CONTENT_CREATED: "content.created",
  CONTENT_UPDATED: "content.updated",
  CONTENT_DELETED: "content.deleted",
  CONTENT_PUBLISHED: "content.published",
  CONTENT_UNPUBLISHED: "content.unpublished",
  CONTENT_VERSION_RESTORED: "content.version_restored",
  CONTENT_TRASH_RESTORED: "content.trash_restored",
  CONTENT_PERMANENTLY_DELETED: "content.permanently_deleted",

  // Single Types
  SINGLE_TYPE_UPDATED: "single_type.updated",

  // Media
  MEDIA_UPLOADED: "media.uploaded",
  MEDIA_DELETED: "media.deleted",

  // Tenant
  TENANT_CREATED: "tenant.created",
  TENANT_UPDATED: "tenant.updated",
  TENANT_DELETED: "tenant.deleted",
  MEMBER_ADDED: "tenant.member_added",
  MEMBER_REMOVED: "tenant.member_removed",
  MEMBER_ROLE_CHANGED: "tenant.member_role_changed",

  // Platform Users & IAM
  USER_CREATED: "user.created",
  USER_UPDATED: "user.updated",
  USER_ROLE_CHANGED: "user.role_changed",
  USER_PASSWORD_RESET: "user.password_reset",
  USER_DELETED: "user.deleted",
  USER_SESSIONS_REVOKED: "user.sessions_revoked",
  USER_OVERRIDE_UPDATED: "user.override_updated",
  RBAC_UPDATED: "rbac.updated",

  // Enterprise Licenses
  LICENSE_GENERATED: "license.generated",
  LICENSE_REVEALED: "license.revealed",
  LICENSE_UPDATED: "license.updated",
  LICENSE_REVOKED: "license.revoked",
  LICENSE_REACTIVATED: "license.reactivated",
  LICENSE_DELETED: "license.deleted",
  LICENSE_ACTIVATION_RELEASED: "license.activation_released",

  // API Tokens
  TOKEN_CREATED: "api_token.created",
  TOKEN_UPDATED: "api_token.updated",
  TOKEN_ROTATED: "api_token.rotated",
  TOKEN_DELETED: "api_token.deleted",

  // Webhooks
  WEBHOOK_CREATED: "webhook.created",
  WEBHOOK_UPDATED: "webhook.updated",
  WEBHOOK_DELETED: "webhook.deleted",
  WEBHOOK_DLQ_REPLAYED: "webhook.dlq_replayed",
  WEBHOOK_DLQ_DELETED: "webhook.dlq_deleted",
  WEBHOOK_DLQ_PURGED: "webhook.dlq_purged",

  // Settings
  SETTINGS_UPDATED: "settings.updated",
  SECRET_REVEALED: "settings.secret_revealed",
  CACHE_PURGED: "settings.cache_purged",

  // Frontend Builder
  FRONTEND_BUILD_GENERATED: "frontend_build.generated",
  FRONTEND_BUILD_DEPLOYED: "frontend_build.deployed",
  FRONTEND_BUILD_ITERATED: "frontend_build.iterated",
  FRONTEND_BUILD_UPDATED: "frontend_build.updated",
  FRONTEND_BUILD_DELETED: "frontend_build.deleted",

  // Proposals
  PROPOSAL_CREATED: "proposal.created",
  PROPOSAL_UPDATED: "proposal.updated",
  PROPOSAL_DELETED: "proposal.deleted",

  // Infrastructure
  VERCEL_PROJECT_DELETED: "vercel_project.deleted",
  DATABASE_TESTED: "database.tested",
  DATABASE_COOLDOWN_CLEARED: "database.cooldown_cleared",
  VPS_ACTION_EXECUTED: "vps.action_executed",
} as const
