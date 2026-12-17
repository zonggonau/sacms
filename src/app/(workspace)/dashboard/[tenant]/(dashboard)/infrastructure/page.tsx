"use client"

import { Suspense, useCallback, useEffect, useState } from "react"
import { useParams, useSearchParams } from "next/navigation"
import { Server, Rocket, Globe, Variable, Database } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { HostingDeploymentsView } from "./hosting-deployments-view"
import { DatabaseStorageView } from "./database-storage-view"
import { EnvironmentView } from "./environment-view"
import { checkEnterpriseModeAction } from "@/actions/billing"

type TabKey = "hosting" | "domains" | "database" | "environment"

interface NavItem {
  key: TabKey
  label: string
  description: string
  icon: typeof Server
}

const NAV_ITEMS: NavItem[] = [
  {
    key: "hosting",
    label: "Deployments & Hosting",
    description: "Status deploy, logs, dan URL live",
    icon: Rocket,
  },
  {
    key: "domains",
    label: "Custom Domains & DNS",
    description: "Kelola domain kustom, SSL, & diagnostik DNS",
    icon: Globe,
  },
  {
    key: "database",
    label: "Database & Storage",
    description: "Database terisolasi & Object Storage",
    icon: Database,
  },
  {
    key: "environment",
    label: "Environment Variables",
    description: "Variabel build aman untuk frontend Next.js",
    icon: Variable,
  },
]

function InfrastructureShell() {
  const params = useParams()
  const searchParams = useSearchParams()
  const tenantSlug = params?.tenant as string

  const urlTab = searchParams.get("tab")

  const parseTab = (value: string | null): TabKey => {
    if (value === "domains") return "domains"
    if (value === "database") return "database"
    if (value === "environment") return "environment"
    return "hosting"
  }

  const [tab, setTab] = useState<TabKey>(() => parseTab(urlTab))

  // Sync tab when navigating via sidebar/links with ?tab=...
  useEffect(() => {
    if (urlTab) {
      setTab(parseTab(urlTab))
    }
  }, [urlTab])

  const selectTab = useCallback((next: TabKey) => {
    setTab(next)
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href)
      url.searchParams.set("tab", next)
      window.history.replaceState({}, "", url.toString())
    }
  }, [])

  // Keep heavy sub-views mounted once visited so state survives tab switching
  const [mounted, setMounted] = useState<Record<string, boolean>>(() => ({
    hosting: tab === "hosting" || tab === "domains",
    database: tab === "database",
    environment: tab === "environment",
  }))
  useEffect(() => {
    setMounted((m) => {
      if (tab === "hosting" || tab === "domains") return m.hosting ? m : { ...m, hosting: true }
      if (tab === "environment") return m.environment ? m : { ...m, environment: true }
      if (tab === "database") return m.database ? m : { ...m, database: true }
      return m
    })
  }, [tab])

  // Live telemetry summary (updated from real endpoints + synced by child views)
  const [telemetry, setTelemetry] = useState({
    hostingState: "idle" as "live" | "staged" | "idle",
    hostingStatus: "Memuat status...",
    domainsCount: 0,
    databaseType: "Database Bersama (Shared)",
    envCount: 0,
  })

  useEffect(() => {
    if (!tenantSlug) return
    Promise.all([
      checkEnterpriseModeAction(tenantSlug).catch(() => false),
      fetch(`/api/tenant/${tenantSlug}/environment`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`/api/tenant/${tenantSlug}/infrastructure`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`/api/tenant/${tenantSlug}/white-label/domain`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ])
      .then(([isEnterpriseWorkspace, envData, infraData, deployData, domainData]) => {
        const envKeys = Array.isArray(envData?.customVars) ? envData.customVars.length : 0
        const dbLabel = infraData?.isCustomDbConfigured
          ? isEnterpriseWorkspace
            ? "Dedicated Enterprise"
            : "Database Sendiri (BYODB)"
          : isEnterpriseWorkspace
            ? "Dedicated Enterprise"
            : "Database Bersama (Shared)"

        const activeVercelUrl = deployData?.vercelDeploymentUrl || domainData?.vercelDeployment?.url || null
        const hasProduction = Boolean(activeVercelUrl && deployData?.hasProduction)
        const hasSource = Boolean(deployData?.sourceRevision)
        const domainsCount = Array.isArray(domainData?.domains) ? domainData.domains.length : undefined

        setTelemetry((prev) => ({
          ...prev,
          databaseType: dbLabel,
          envCount: envKeys,
          hostingState: hasProduction ? "live" : hasSource ? "staged" : "idle",
          hostingStatus: hasProduction
            ? "Live di SaCMS Cloud"
            : hasSource
              ? "Siap Deploy Production"
              : "Belum Di-deploy",
          ...(domainsCount !== undefined ? { domainsCount } : {}),
        }))
      })
      .catch(() => {
        setTelemetry((prev) => ({
          ...prev,
          hostingStatus: prev.hostingStatus === "Memuat status..." ? "Belum Di-deploy" : prev.hostingStatus,
        }))
      })
  }, [tenantSlug])

  const handleHostingTelemetrySync = useCallback(
    (patch: { hasProduction?: boolean; hasSource?: boolean; domainsCount?: number }) => {
      setTelemetry((prev) => ({
        ...prev,
        ...(patch.hasProduction !== undefined || patch.hasSource !== undefined
          ? {
              hostingState: patch.hasProduction ? "live" : patch.hasSource ? "staged" : "idle",
              hostingStatus: patch.hasProduction
                ? "Live di SaCMS Cloud"
                : patch.hasSource
                  ? "Siap Deploy Production"
                  : "Belum Di-deploy",
            }
          : {}),
        ...(patch.domainsCount !== undefined ? { domainsCount: patch.domainsCount } : {}),
      }))
    },
    [],
  )

  const handleEnvCountChange = useCallback((count: number) => {
    setTelemetry((prev) => ({ ...prev, envCount: count }))
  }, [])

  const handleDatabaseLabelChange = useCallback((label: string) => {
    setTelemetry((prev) => ({ ...prev, databaseType: label }))
  }, [])

  return (
    <div className="flex flex-1 flex-col w-full min-h-[calc(100vh-4rem)] bg-background">
      {/* Top Banner Header */}
      <div className="border-b border-border/70 bg-card/40 backdrop-blur-xs px-4 md:px-6 lg:px-8 py-5">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0 shadow-xs">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl lg:text-2xl font-black tracking-tight text-foreground">
                  Hosting &amp; Infrastruktur
                </h1>
                <Badge variant="outline" className="text-[10px] font-bold uppercase tracking-wider text-primary border-primary/30 bg-primary/5">
                  Cloud Management
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Pusat kendali deployment frontend, manajemen domain kustom, variabel environment, dan koneksi database.
              </p>
            </div>
          </div>

          {/* Telemetry Status Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className={cn(
                "flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold",
                telemetry.hostingState === "live"
                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                  : telemetry.hostingState === "staged"
                    ? "bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-400"
                    : "bg-muted/60 border-border/60 text-muted-foreground"
              )}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  telemetry.hostingState === "live"
                    ? "bg-emerald-500 animate-pulse"
                    : telemetry.hostingState === "staged"
                      ? "bg-amber-500"
                      : "bg-muted-foreground/50"
                )}
              />
              <Rocket className="h-3.5 w-3.5" />
              <span>{telemetry.hostingStatus}</span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-muted/60 border border-border/60 text-muted-foreground text-xs font-medium">
              <Database className="h-3.5 w-3.5 text-primary" />
              <span>{telemetry.databaseType}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Top Horizontal Navigation Bar (Full-Width, No Cramped Double Sidebar) */}
      <div className="border-b border-border/70 bg-card/25 px-4 md:px-6 lg:px-8 sticky top-0 z-10 backdrop-blur-md">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 py-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none flex-1">
            {NAV_ITEMS.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  onClick={() => selectTab(item.key)}
                  className={cn(
                    "flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-all cursor-pointer group",
                    active
                      ? "bg-primary text-primary-foreground shadow-xs shadow-primary/20"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                  )}
                >
                  <item.icon className={cn("h-4 w-4 shrink-0 transition-transform group-hover:scale-105", active ? "text-primary-foreground" : "text-muted-foreground group-hover:text-foreground")} />
                  <span>{item.label}</span>
                  {item.key === "domains" && telemetry.domainsCount > 0 && (
                    <Badge variant="outline" className={cn(
                      "text-[10px] h-4 px-1 rounded-full font-bold ml-0.5",
                      active ? "border-primary-foreground/30 bg-primary-foreground/20 text-primary-foreground" : "border-border text-muted-foreground"
                    )}>
                      {telemetry.domainsCount}
                    </Badge>
                  )}
                  {item.key === "environment" && telemetry.envCount > 0 && (
                    <Badge variant="outline" className={cn(
                      "text-[10px] h-4 px-1 rounded-full font-bold ml-0.5",
                      active ? "border-primary-foreground/30 bg-primary-foreground/20 text-primary-foreground" : "border-border text-muted-foreground"
                    )}>
                      {telemetry.envCount}
                    </Badge>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Main Full-Width Content Pane */}
      <main className="flex-1 w-full max-w-7xl mx-auto p-4 md:p-6 lg:p-8 space-y-6">
        {/* Single mounted instance serves both Tab 1 (Hosting) and Tab 2 (Domains) — prevents duplicate fetches & pings */}
        <div hidden={tab !== "hosting" && tab !== "domains"}>
          {mounted.hosting && (
            <HostingDeploymentsView
              tenantSlug={tenantSlug}
              visibleSection={tab === "domains" ? "domains" : "hosting"}
              onNavigate={(t) => selectTab(t as TabKey)}
              onTelemetrySync={handleHostingTelemetrySync}
            />
          )}
        </div>

        {/* Tab 3: Database & Storage */}
        <div hidden={tab !== "database"}>
          {mounted.database && (
            <DatabaseStorageView
              tenantSlug={tenantSlug}
              onDatabaseLabelChange={handleDatabaseLabelChange}
            />
          )}
        </div>

        {/* Tab 4: Environment */}
        <div hidden={tab !== "environment"}>
          {mounted.environment && (
            <EnvironmentView
              tenantSlug={tenantSlug}
              onCountChange={handleEnvCountChange}
              onNavigateHosting={() => selectTab("hosting")}
            />
          )}
        </div>
      </main>
    </div>
  )
}

export default function TenantInfrastructurePage() {
  return (
    <Suspense
      fallback={
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
          <Skeleton className="h-10 w-full max-w-md rounded-xl" />
          <Skeleton className="h-56 w-full rounded-2xl" />
        </div>
      }
    >
      <InfrastructureShell />
    </Suspense>
  )
}
