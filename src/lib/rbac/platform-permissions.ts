export interface DefaultPlatformPermission {
  name: string
  displayName: string
  description: string
  category: "workspaces" | "users" | "billing" | "system" | "support" | "security"
}

export const DEFAULT_PLATFORM_PERMISSIONS: readonly DefaultPlatformPermission[] = [
  // Workspaces & Tenants
  { name: "workspaces.create", displayName: "Create Workspaces", description: "Ability to create new workspace instances", category: "workspaces" },
  { name: "workspaces.manage_own", displayName: "Manage Own Workspaces", description: "Configure settings for owned workspaces", category: "workspaces" },
  { name: "workspaces.manage_all", displayName: "Manage All Workspaces", description: "Super Admin full control over all platform workspaces", category: "workspaces" },
  { name: "workspaces.delete", displayName: "Delete Workspaces", description: "Ability to delete workspaces", category: "workspaces" },
  // Platform Accounts & Users
  { name: "users.manage_platform", displayName: "Manage Platform Accounts", description: "Manage platform users, roles, and plan overrides", category: "users" },
  { name: "users.view_platform", displayName: "View Platform Directory", description: "Browse platform account owners and admins", category: "users" },
  { name: "users.invite_members", displayName: "Invite Workspace Members", description: "Invite team members into owned workspaces", category: "users" },
  // Billing & Subscriptions
  { name: "billing.manage_own", displayName: "Manage Own Subscriptions", description: "Subscribe to plans, manage payment methods, view invoices", category: "billing" },
  { name: "billing.manage_all", displayName: "Manage Platform Billing", description: "Super Admin control over pricing plans and global billing", category: "billing" },
  // Platform System & Infrastructure
  { name: "settings.manage_platform", displayName: "Manage Platform Settings", description: "Configure global system settings and defaults", category: "system" },
  { name: "infrastructure.manage", displayName: "Manage Infrastructure", description: "Configure multi-tenant databases and storage buckets", category: "system" },
  { name: "audit_logs.view_all", displayName: "View Platform Audit Logs", description: "Super Admin access to platform-wide audit trail", category: "system" },
  // Support & Customer Service
  { name: "support.view", displayName: "View Support Tickets", description: "View all workspace and account support tickets", category: "support" },
  { name: "support.reply", displayName: "Reply Support Tickets", description: "Reply to customer support conversations and live chat", category: "support" },
  { name: "support.manage", displayName: "Manage Support Queue", description: "Change ticket status, priority, and close support tickets", category: "support" },
  // Security & Licenses
  { name: "licenses.manage", displayName: "Manage Enterprise Licenses", description: "Generate, inspect, and revoke Enterprise RSA licenses", category: "security" },
  { name: "rbac.manage", displayName: "Manage Platform RBAC", description: "Configure platform role permissions", category: "security" },
] as const

export const SYSTEM_PLATFORM_PERMISSION_NAMES = new Set(
  DEFAULT_PLATFORM_PERMISSIONS.map((p) => p.name),
)
