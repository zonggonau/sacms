"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { 
  Check, CreditCard, Clock, Calendar,
  ArrowUpRight, AlertCircle, Zap, ShieldCheck,
  History, ExternalLink, FileText, BarChart3,
  HardDrive, Users, Database, Package, Shield, Bot, Sparkles,
  Layers, Download, Server
} from "lucide-react"
import { Progress } from "@/components/ui/progress"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import { checkEnterpriseModeAction } from "@/actions/billing"
import { getGlobalWorkspaceIdAction } from "@/actions/tenant"
import { generateInvoicePDF } from "@/lib/pdf-generator"
import { PAYMENT_WINDOW_HOURS } from "@/lib/billing/payment-window"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"

interface Subscription {
  id: string
  plan: string
  status: string
  currentPeriodEnd: string | null
}

interface Invoice {
  id: string
  amount: number
  status: string
  createdAt: string
  midtransInvoiceId: string | null
  isTransaction?: boolean
  orderId?: string | null
  itemType?: "plan" | "addon" | "ai_credits" | "template"
  payUrl?: string | null
  expiresAt?: string | null
  plan?: string
  planLabel?: string
}

const formatDeadline = (iso: string) => new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })

const BILLING_ITEM_LABEL: Record<string, string> = {
  plan: "Langganan",
  addon: "Add-on",
  ai_credits: "AI Credits",
  template: "Website Template",
}

const BILLING_STATUS_LABEL: Record<string, string> = {
  paid: "Lunas",
  pending: "Menunggu pembayaran",
  cancelled: "Dibatalkan",
  failed: "Gagal",
  expired: "Kedaluwarsa",
}

const BILLING_STATUS_STYLE: Record<string, string> = {
  paid: "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400",
  pending: "bg-amber-500/10 border-amber-500/20 text-amber-700 dark:text-amber-400",
  cancelled: "bg-muted border-border text-muted-foreground",
  failed: "bg-red-500/10 border-red-500/20 text-red-600 dark:text-red-400",
  expired: "bg-muted border-border text-muted-foreground",
}

/** Full, static Tailwind class strings per count (Tailwind's JIT scanner
 *  needs the literal class name present in source — a template string
 *  built from a variable count wouldn't be picked up). A fixed 4-column
 *  grid left a blank 4th slot whenever the owning account hides the Free
 *  tier (3 plans instead of 4 — see /api/tenant/[tenant]/subscriptions/plans)
 *  — confirmed live — so the column count now tracks however many plans
 *  are actually being shown, filling the grid's full width either way. */
// Underline-tab look (not shadcn Tabs' own default pill look) — overrides
// every default TabsList/TabsTrigger class that would otherwise change the
// resting appearance of this section's tab bar.
const SECTION_TABS_LIST_CLASS = "flex w-full h-auto items-center justify-start gap-1 rounded-none bg-transparent p-0 border-b border-border/60"
const SECTION_TAB_TRIGGER_CLASS = "h-auto flex-none items-center justify-center gap-1.5 whitespace-nowrap rounded-none border-0 border-b-2 border-transparent bg-transparent px-4 py-2.5 text-xs font-bold tracking-tight text-muted-foreground shadow-none -mb-px cursor-pointer hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:bg-transparent dark:data-[state=active]:border-primary"

function planGridCols(count: number): string {
  switch (count) {
    case 1: return "grid-cols-1"
    case 2: return "grid-cols-1 sm:grid-cols-2"
    case 3: return "grid-cols-1 sm:grid-cols-3"
    default: return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
  }
}

export default function TenantSubscriptionsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const params = useParams()
  const searchParams = useSearchParams()
  const tenantSlug = params?.tenant as string
  const { toast } = useToast()

  const tabParam = searchParams?.get('tab')
  const [aiBalance, setAiBalance] = useState<{ remaining: number; total: number; isUnlimited: boolean } | null>(null)
  useEffect(() => {
    fetch("/api/ai/account-credits", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data && setAiBalance({ remaining: data.creditsRemaining, total: data.creditsTotal, isUnlimited: data.isUnlimited }))
      .catch(() => {})
  }, [])
  const initialSection: 'plans' | 'storage' | 'addons' | 'ai-plans' =
    tabParam === 'storage'
      ? 'storage'
      : tabParam === 'addons'
        ? 'addons'
        : tabParam === 'ai-plans'
          ? 'ai-plans'
          : 'plans'

  const [subscription, setSubscription] = useState<Subscription>({ id: '', plan: 'free', status: 'active', currentPeriodEnd: null })
  const [activeAddons, setActiveAddons] = useState<string[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [plans, setPlans] = useState<any[]>([])
  const [usage, setUsage] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingTenants, setLoadingTenants] = useState(true)
  const [billingInterval, setBillingInterval] = useState<'month' | 'year'>('year')
  const [activeSection, setActiveSection] = useState<'plans' | 'storage' | 'addons' | 'ai-plans'>(initialSection)
  const handleSectionTabChange = (section: string) => {
    setActiveSection(section as 'plans' | 'storage' | 'addons' | 'ai-plans')
    const url = new URL(window.location.href)
    if (section === 'plans') url.searchParams.delete('tab')
    else url.searchParams.set('tab', section)
    window.history.replaceState({}, '', url.toString())
  }
  const [isEnterpriseMode, setIsEnterpriseMode] = useState(false)
  const [globalTenantId, setGlobalTenantId] = useState<string | null>(null)

  const [liveTenants, setLiveTenants] = useState<any[]>([])

  useEffect(() => {
    async function fetchLiveTenants() {
      try {
        setLoadingTenants(true)
        const res = await fetch("/api/tenants")
        if (res.ok) {
          const data = await res.json()
          setLiveTenants(data.tenants || [])
        }
      } catch (error) {
        console.error("Failed to fetch live tenants in subscriptions:", error)
      } finally {
        setLoadingTenants(false)
      }
    }
    if (status === "authenticated" && session?.user) {
      fetchLiveTenants()
    } else if (status === "unauthenticated") {
      setLoadingTenants(false)
    }
  }, [session, status])

  const combinedTenants = useMemo(() => {
    const staticTenants = session?.user?.tenants || []
    const combined = [...staticTenants]
    for (const t of liveTenants) {
      if (!combined.some(x => x.id === t.id)) {
        combined.push(t)
      }
    }
    return combined
  }, [session, liveTenants])

  const currentTenant = useMemo(() => 
    combinedTenants.find(t => t.slug === tenantSlug || t.id === tenantSlug), 
    [combinedTenants, tenantSlug]
  )

  const [cancelTarget, setCancelTarget] = useState<Invoice | null>(null)

  const handleCancelTransaction = async () => {
    if (!cancelTarget?.orderId) return
    const res = await fetch(`/api/tenant/${tenantSlug}/transactions/${encodeURIComponent(cancelTarget.orderId)}/cancel`, { method: "POST" })
    const data = await res.json().catch(() => null)
    if (!res.ok) {
      toast({ variant: "destructive", title: "Gagal membatalkan", description: data?.error || "Coba lagi sebentar." })
      return
    }
    toast({ title: "Pembayaran dibatalkan", description: "Order ini tidak akan diproses lagi." })
    setCancelTarget(null)
    await fetchBillingData()
  }

  const fetchBillingData = useCallback(async () => {
    if (!tenantSlug) return
    try {
      const [subRes, invRes, plansRes, usageRes] = await Promise.all([
        fetch(`/api/tenant/${tenantSlug}/subscription/prorate`),
        fetch(`/api/tenant/${tenantSlug}/invoices`),
        fetch(`/api/tenant/${tenantSlug}/subscriptions/plans`),
        fetch(`/api/tenant/${tenantSlug}/billing/usage`),
      ])
      
      if (subRes.ok) {
        const data = await subRes.json()
        // If null, treat as free
        setSubscription(data.subscription || { plan: 'free', status: 'active', currentPeriodEnd: null })
        if (data.activeAddons) {
          setActiveAddons(data.activeAddons)
        }
      }
      if (invRes.ok) {
        const data = await invRes.json()
        setInvoices(data.invoices || [])
      }
      if (plansRes.ok) {
        const data = await plansRes.json()
        setPlans(data.plans || [])
      }
      if (usageRes.ok) {
        const data = await usageRes.json()
        setUsage(data.usage || [])
      }

      const enterprise = await checkEnterpriseModeAction(tenantSlug)
      setIsEnterpriseMode(enterprise)
      
      const globalId = await getGlobalWorkspaceIdAction()
      setGlobalTenantId(globalId)
    } catch (err) {
      console.error("Billing fetch error:", err)
    } finally {
      setLoading(false)
    }
  }, [tenantSlug])

  useEffect(() => {
    if (session?.user?.id) void fetchBillingData()
  }, [session?.user?.id, fetchBillingData])

  // Enterprise workspaces have no "Paket Langganan" tab (see the tab bar
  // below) — if nothing in the URL asked for a specific tab, land on
  // Storage instead of the now-hidden Plans section once we know this
  // workspace is enterprise-licensed. An explicit ?tab=... deep link is
  // always respected as-is.
  useEffect(() => {
    if (isEnterpriseMode && !tabParam && activeSection === 'plans') {
      setActiveSection('storage')
    }
  }, [isEnterpriseMode, tabParam, activeSection])

  const formatPrice = (amount: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      minimumFractionDigits: 0,
    }).format(amount)
  }

  if (status === "loading" || loading || loadingTenants) {
    return (
      <div className="flex flex-1 flex-col w-full">
        <div className="flex-1 bg-background text-foreground flex flex-col w-full">
          <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-8 animate-in fade-in duration-300">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border/60">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <Skeleton className="h-8 w-56 rounded-xl" />
                  <Skeleton className="h-5 w-20 rounded-full" />
                </div>
                <Skeleton className="h-3.5 w-72 max-w-full rounded-md" />
              </div>
              <Skeleton className="h-9 w-32 rounded-xl" />
            </div>

            <Card className="border border-border/80 shadow-xs bg-card rounded-2xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-border/60 pb-4">
                <div className="space-y-1.5">
                  <Skeleton className="h-5 w-36 rounded-md" />
                  <Skeleton className="h-3.5 w-60 rounded-md" />
                </div>
                <Skeleton className="h-8 w-28 rounded-lg" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="p-4 border border-border/60 rounded-xl space-y-2">
                    <div className="flex justify-between">
                      <Skeleton className="h-3 w-20 rounded-md" />
                      <Skeleton className="h-3 w-12 rounded-md" />
                    </div>
                    <Skeleton className="h-2 w-full rounded-full" />
                  </div>
                ))}
              </div>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {Array.from({ length: 3 }).map((_, i) => (
                <Card key={i} className="border border-border/80 shadow-xs bg-card rounded-2xl p-6 space-y-5">
                  <div className="space-y-3">
                    <Skeleton className="h-6 w-28 rounded-md" />
                    <Skeleton className="h-8 w-36 rounded-lg" />
                    <Skeleton className="h-3.5 w-full rounded-md" />
                  </div>
                  <Skeleton className="h-10 w-full rounded-xl" />
                </Card>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  // Workspace with no subscription is on 'free' plan
  const currentPlanSlug = subscription?.plan || 'free'
  const currentPlan = plans.find(p => p.id === currentPlanSlug) || plans.find(p => p.id === 'free')

  // Every admin-defined workspace tier (free/starter/pro/business/...)
  // EXCEPT "enterprise" — that one's dedicated-DB provisioning lives in
  // Infrastructure > Database & Storage, not this checkout grid. A fixed
  // allow-list here used to silently drop any new tier an admin added
  // (confirmed live: the new Starter plan never appeared, even though
  // the API already returned it) — excluding by name instead of
  // including by name means a future tier shows up by construction.
  const mainPlans = plans
    .filter(p => p.type === "workspace" && (p.id || '').toLowerCase() !== 'enterprise')
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.price - b.price)
  // Storage-related add-ons (extra storage top-up) get their own tab
  // instead of sitting in the generic add-on grid, mirroring the
  // Infrastructure page's "Database & Storage" grouping.
  const STORAGE_QUOTA_TYPES = ['storage']
  const addonPlans = plans.filter(p => p.type === "addons" && p.listed !== false && !STORAGE_QUOTA_TYPES.includes(p.quotaType))
  const storagePlans = plans.filter(p => p.type === "addons" && p.listed !== false && STORAGE_QUOTA_TYPES.includes(p.quotaType))
  const aiCreditPlans = plans.filter(p => p.type === "ai_plan")
  const storageUsage = usage.find((u) => u.unit === "bytes")

  return (
    <div className="flex flex-1 flex-col w-full">
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-8">

          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">Langganan & Tagihan</h1>
              <p className="text-xs text-muted-foreground mt-1">Kelola paket dan riwayat pembayaran.</p>
            </div>
            <div className="flex items-center gap-3 bg-card p-2 px-4 rounded-xl border border-border/80 shadow-xs">
              <Package className="h-5 w-5 text-primary" />
              <div className="flex flex-col">
                <span className="text-[10px] font-bold uppercase text-muted-foreground leading-none mb-1">Paket Aktif</span>
                <span className="text-sm font-bold uppercase tracking-tight text-foreground">{subscription?.plan || "Free"}</span>
              </div>
            </div>
          </div>

          {tenantSlug === globalTenantId ? (
            <Card className="border border-border/80 shadow-xs bg-card text-card-foreground overflow-hidden rounded-2xl relative">
              <CardContent className="p-16 relative flex flex-col items-center justify-center text-center">
                <ShieldCheck className="h-16 w-16 text-primary mb-4 opacity-40" />
                <h2 className="text-2xl font-black tracking-tight text-foreground">Akun Sistem Global</h2>
                <p className="text-muted-foreground mt-2 max-w-lg mx-auto text-xs leading-relaxed">Tagihan dan batas paket tidak berlaku untuk workspace sistem ini.</p>
              </CardContent>
            </Card>
          ) : (
            <>
          {/* Current Status Card */}
          <Card className="border border-border/80 shadow-xs bg-card/60 backdrop-blur-xs text-card-foreground overflow-hidden rounded-2xl relative">
            <CardContent className="p-6 relative">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Badge className="bg-primary/10 text-primary border border-primary/20 font-bold px-2.5 py-0.5 uppercase tracking-wider text-[10px] rounded-full">
                      Langganan Saat Ini
                    </Badge>
                  </div>
                  <h2 className="text-2xl lg:text-3xl font-black tracking-tight">
                    {currentPlan?.name || (currentPlanSlug === 'free' ? 'Workspace Gratis' : currentPlanSlug)}
                  </h2>
                  <div className="flex flex-wrap gap-5 text-xs font-medium text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-primary" />
                      Status: <span className="font-bold uppercase tracking-wider text-primary">{subscription?.status || 'Active'}</span>
                    </div>
                    {subscription?.currentPeriodEnd && (
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-primary" />
                        Periode Tagihan: <span className="font-bold text-foreground">{new Date(subscription.currentPeriodEnd).toLocaleDateString('id-ID')}</span>
                      </div>
                    )}
                    {(subscription as any)?.cancelAtPeriodEnd && (
                      <div className="flex items-center gap-1.5 text-destructive">
                        <AlertCircle className="h-3.5 w-3.5" />
                        <span className="font-bold text-xs">Dibatalkan – aktif hingga akhir periode</span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right hidden md:block">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Biaya Tahunan</p>
                    <p className="text-xl font-black text-foreground">{formatPrice((currentPlan?.yearlyPrice !== undefined ? currentPlan?.yearlyPrice : (currentPlan?.price || 0) * 10) * (subscription?.plan === 'free' ? 0 : 1))}</p>
                  </div>
                  {subscription?.status === 'trialing' ? (
                    <Button 
                      variant="default" 
                      className="h-10 px-6 font-bold text-xs rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm"
                      onClick={() => router.push(`/dashboard/${tenantSlug}/subscriptions/checkout?plan=${subscription?.plan || 'pro'}&interval=year`)}
                    >
                      Bayar Sekarang
                    </Button>
                  ) : currentPlanSlug !== 'free' && subscription?.status === 'active' && !(subscription as any)?.cancelAtPeriodEnd ? (
                    // A paid, active subscription has no self-service
                    // cancel action — once billed and active, the only
                    // option here is reviewing past invoices. Enforced
                    // server-side too (see subscription/cancel/route.ts),
                    // not just hidden client-side.
                    <Button
                      variant="outline"
                      className="h-10 px-5 font-bold rounded-xl text-xs border-border shadow-xs"
                      onClick={() => {
                        const el = document.getElementById('billing-history')
                        if (el) el.scrollIntoView({ behavior: 'smooth' })
                      }}
                    >
                      Riwayat Tagihan
                    </Button>
                  ) : (
                    <Button 
                      variant="outline" 
                      className="h-10 px-6 font-bold rounded-xl text-xs border-border shadow-xs"
                      onClick={() => {
                        const el = document.getElementById('billing-history')
                        if (el) el.scrollIntoView({ behavior: 'smooth' })
                      }}
                    >
                      Riwayat Tagihan
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Usage Limits Section */}
          <div className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" /> Penggunaan Sumber Daya Workspace
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {usage.map((item) => {
                const percentage = item.limit > 0 ? Math.min(100, (item.current / item.limit) * 100) : 0
                const isNearingLimit = percentage > 80
                
                const formatValue = (val: number, unit: string) => {
                  if (unit === "bytes") {
                    const gb = val / (1024 * 1024 * 1024)
                    return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(val / (1024 * 1024)).toFixed(0)} MB`
                  }
                  return val.toLocaleString()
                }

                return (
                  <Card key={item.label} className="border border-border/70 shadow-xs bg-card rounded-2xl overflow-hidden">
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-muted-foreground">
                          {item.unit === "entries" ? <Database className="h-4 w-4 text-primary" /> : 
                           item.unit === "bytes" ? <HardDrive className="h-4 w-4 text-primary" /> : 
                           item.unit === "tokens" ? <Bot className="h-4 w-4 text-primary" /> :
                           <Users className="h-4 w-4 text-primary" />}
                          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{item.label}</span>
                        </div>
                        {isNearingLimit && <AlertCircle className="h-3.5 w-3.5 text-amber-500 animate-pulse" />}
                      </div>
                      
                      <div className="space-y-1.5">
                        <div className="flex items-baseline justify-between">
                          <p className="text-xl font-black text-foreground">{formatValue(item.current, item.unit)}</p>
                          <p className="text-[10px] font-semibold text-muted-foreground">Limit: {formatValue(item.limit, item.unit)}</p>
                        </div>
                        <Progress value={percentage} className="h-1.5 bg-muted rounded-full" />
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          </div>

          {/* Plans / Storage / Add-ons / AI Credits Section Tabs */}
          <Tabs value={activeSection} onValueChange={handleSectionTabChange}>
            <TabsList className={SECTION_TABS_LIST_CLASS}>
              {/* Enterprise workspaces are covered by the owner's account-level
                  license, not a workspace plan tier — no plan to pick, so this
                  tab (and the grid below it) is hidden for them. They still
                  manage their own storage allocation/top-ups and AI credits,
                  which is exactly what the remaining tabs are for. */}
              {!isEnterpriseMode && (
                <TabsTrigger value="plans" className={SECTION_TAB_TRIGGER_CLASS}>
                  <Layers className="h-3.5 w-3.5" /> Paket Langganan ({mainPlans.length})
                </TabsTrigger>
              )}
              <TabsTrigger value="storage" className={SECTION_TAB_TRIGGER_CLASS}>
                <HardDrive className="h-3.5 w-3.5" /> Storage ({storagePlans.length})
              </TabsTrigger>
              <TabsTrigger value="addons" className={SECTION_TAB_TRIGGER_CLASS}>
                <Package className="h-3.5 w-3.5" /> Add-on & Ekstra Kuota ({addonPlans.length})
              </TabsTrigger>
              <TabsTrigger value="ai-plans" className={SECTION_TAB_TRIGGER_CLASS}>
                <Bot className="h-3.5 w-3.5" /> AI Credits ({aiCreditPlans.length})
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {/* Main Plans Grid */}
          {!isEnterpriseMode && activeSection === 'plans' && (
            <div className="space-y-6">
              {/* Header Title & Description on Top */}
              <div className="space-y-1">
                <h2 className="text-xl lg:text-2xl font-black tracking-tight text-foreground">Paket Langganan Workspace</h2>
                <p className="text-xs sm:text-sm text-muted-foreground">Pilih paket langganan workspace Anda: Free, Starter, Pro, atau Business.</p>
              </div>

              <div className={cn("grid gap-5", planGridCols(mainPlans.length))}>
                {mainPlans.map((plan) => {
                  const isCurrent = plan.id === currentPlanSlug
                  const displayPrice = plan.yearlyPrice !== undefined ? plan.yearlyPrice : plan.price * 10
                  const isBusinessPlan = plan.id.toLowerCase().includes('business') || plan.id.toLowerCase().includes('bisnis') || plan.id.toLowerCase().includes('enterprise')
                  const isProPlan = plan.id.toLowerCase().includes('pro')

                  return (
                    <Card key={plan.id} className={cn(
                      "border rounded-2xl bg-card shadow-xs relative flex flex-col transition-all duration-200 hover:shadow-md",
                      isCurrent
                        ? "border-primary ring-2 ring-primary/20 bg-primary/[0.02]"
                        : isBusinessPlan
                        ? "border-purple-500/40 hover:border-purple-500 bg-gradient-to-b from-card to-purple-500/[0.02]"
                        : isProPlan
                        ? "border-primary/40 hover:border-primary bg-gradient-to-b from-card to-primary/[0.02]"
                        : plan.popular
                        ? "border-primary/50 hover:border-primary"
                        : "border-border hover:border-muted-foreground/40"
                    )}>
                      {/* Status / Popular Badge */}
                      {isCurrent ? (
                        <div className="absolute top-3.5 right-3.5 bg-primary text-primary-foreground text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-xs">
                          <Check className="h-3 w-3 stroke-[3]" /> Aktif
                        </div>
                      ) : isBusinessPlan ? (
                        <div className="absolute top-3.5 right-3.5 bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/30 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                          <ShieldCheck className="h-3 w-3" /> Paket Bisnis
                        </div>
                      ) : isProPlan || plan.popular ? (
                        <div className="absolute top-3.5 right-3.5 bg-primary/10 text-primary border border-primary/20 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                          <Sparkles className="h-3 w-3" /> Paling Populer
                        </div>
                      ) : null}

                      <CardHeader className="p-4 pb-2 space-y-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-bold tracking-tight text-foreground">{plan.name}</h3>
                          </div>
                          {plan.description && (
                            <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{plan.description}</p>
                          )}
                        </div>

                        <div className="pt-1">
                          <div className="flex items-baseline gap-1">
                            <span className="text-2xl font-black text-foreground">{formatPrice(displayPrice)}</span>
                            <span className="text-xs font-semibold text-muted-foreground">/tahun</span>
                          </div>
                          {displayPrice > 0 && (
                            <p className="text-[10px] text-muted-foreground font-medium mt-0.5">
                              Setara {formatPrice(Math.round(displayPrice / 12))}/bln (Tagihan Tahunan)
                            </p>
                          )}
                        </div>
                      </CardHeader>

                      <CardContent className="p-4 pt-0 space-y-3.5 flex-1 flex flex-col justify-between">
                        {/* Features List */}
                        <ul className="space-y-2 flex-1 pt-2">
                          {plan.features && plan.features.map((feature: string) => (
                            <li key={feature} className="flex items-start gap-2 text-xs text-foreground/80 leading-snug">
                              <Check className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" strokeWidth={2.5} />
                              <span>{feature}</span>
                            </li>
                          ))}
                        </ul>

                        <div className="pt-2">
                          <Button 
                            className={cn(
                              "w-full h-9 font-bold rounded-xl text-xs transition-all shadow-xs cursor-pointer",
                              isCurrent 
                                ? "bg-primary/10 text-primary cursor-default border border-primary/30 hover:bg-primary/10" 
                                : "bg-primary hover:bg-primary/90 text-primary-foreground"
                            )}
                            onClick={() => !isCurrent && router.push(`/dashboard/${tenantSlug}/subscriptions/checkout?plan=${plan.id}&interval=year`)}
                            disabled={isCurrent}
                          >
                            {isCurrent
                              ? <span className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5" strokeWidth={3} /> Paket Aktif</span>
                              : `Langganan Tahunan`
                            }
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            </div>
          )}

          {/* Storage Section — visible for every workspace, enterprise
              included: an enterprise workspace's own slice of the pooled
              license grant (see EnterpriseLicenseBanner's allocation
              section) is the "plan" storageUsage/storagePlans already
              reflect, and buying a tier here stacks on top of that slice. */}
          {activeSection === 'storage' && (
            <div className="space-y-3">
              <div className="space-y-1">
                <h2 className="text-xl lg:text-2xl font-black tracking-tight text-foreground">Storage & Database</h2>
                <p className="text-xs sm:text-sm text-muted-foreground">Tambah kapasitas storage workspace atau gunakan database & storage sendiri.</p>
              </div>

              {storageUsage && (
                <Card className="border border-border/80 shadow-xs bg-card rounded-2xl overflow-hidden">
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <HardDrive className="h-4 w-4 text-primary" />
                        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Pemakaian Storage</span>
                      </div>
                      {Math.min(100, (storageUsage.current / storageUsage.limit) * 100) > 80 && (
                        <AlertCircle className="h-3.5 w-3.5 text-amber-500 animate-pulse" />
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between">
                        <p className="text-xl font-black text-foreground">
                          {(storageUsage.current / (1024 ** 3)).toFixed(1)} GB
                        </p>
                        <p className="text-[10px] font-semibold text-muted-foreground">
                          Limit: {(storageUsage.limit / (1024 ** 3)).toFixed(1)} GB
                        </p>
                      </div>
                      <Progress value={Math.min(100, (storageUsage.current / storageUsage.limit) * 100)} className="h-1.5 bg-muted rounded-full" />
                    </div>
                  </CardContent>
                </Card>
              )}

              <ActiveServices tenantSlug={tenantSlug} storageTiers={storagePlans} />
              {storagePlans.length === 0 ? (
                <div className="text-center py-16 text-muted-foreground border border-dashed border-border/60 rounded-2xl">
                  <HardDrive className="h-8 w-8 mx-auto mb-2 text-muted-foreground/30" />
                  <p className="font-bold text-xs text-foreground">Belum ada opsi storage tersedia</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {storagePlans.map((addon) => (
                    <AddonCard key={addon.id} addon={addon} tenantSlug={tenantSlug} activeAddons={activeAddons} router={router} formatPrice={formatPrice} />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Add-ons Section */}
          {activeSection === 'addons' && (
            <div className="space-y-3">
              <div className="space-y-1">
                <h2 className="text-xl lg:text-2xl font-black tracking-tight text-foreground">Add-on & Ekstra Kuota</h2>
                <p className="text-xs sm:text-sm text-muted-foreground">Tambahan kuota dan fitur di luar paket utama workspace.</p>
              </div>
              {addonPlans.length === 0 ? (
                <div className="text-center py-16 text-muted-foreground border border-dashed border-border/60 rounded-2xl">
                  <Package className="h-8 w-8 mx-auto mb-2 text-muted-foreground/30" />
                  <p className="font-bold text-xs text-foreground">Belum ada add-on tersedia</p>
                </div>
              ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {addonPlans.map((addon) => (
                  <AddonCard key={addon.id} addon={addon} tenantSlug={tenantSlug} activeAddons={activeAddons} router={router} formatPrice={formatPrice} />
                ))}
              </div>
              )}
            </div>
          )}

          {/* AI Credits Section — top up the account-wide AI credit balance
              (not workspace-specific — see plan-enforcement.ts's
              getUserAiCreditLicense/enforceUserAiCredits, which have no
              tenant dimension at all) from whichever workspace is
              convenient. Reachable via ?tab=ai-plans, the same link several
              other pages (EnterpriseLicenseBanner, the account billing
              page's "Bayar Sekarang") already point at. */}
          {activeSection === 'ai-plans' && (
            <div className="space-y-3">
              <div className="space-y-1">
                <h2 className="text-xl lg:text-2xl font-black tracking-tight text-foreground">Top Up AI Credits</h2>
                <p className="text-xs sm:text-sm text-muted-foreground">Saldo AI Credits berlaku untuk akun Anda secara keseluruhan, bukan hanya workspace ini.</p>
              </div>
              {aiBalance && (
                <div className="flex items-center gap-2 rounded-2xl border border-border/80 bg-card p-4">
                  <Bot className="h-4 w-4 text-primary" />
                  <span className="text-xs text-muted-foreground">Sisa kredit Anda:</span>
                  <span className="text-sm font-black tabular-nums text-foreground">
                    {aiBalance.isUnlimited ? "Tidak terbatas" : `${aiBalance.remaining.toLocaleString("id-ID")} dari ${aiBalance.total.toLocaleString("id-ID")}`}
                  </span>
                </div>
              )}
              {aiCreditPlans.length === 0 ? (
                <div className="text-center py-16 text-muted-foreground border border-dashed border-border/60 rounded-2xl">
                  <Bot className="h-8 w-8 mx-auto mb-2 text-muted-foreground/30" />
                  <p className="font-bold text-xs text-foreground">Belum ada paket AI Credits tersedia</p>
                </div>
              ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {aiCreditPlans.map((addon) => (
                  <AddonCard key={addon.id} addon={addon} tenantSlug={tenantSlug} activeAddons={activeAddons} router={router} formatPrice={formatPrice} />
                ))}
              </div>
              )}
            </div>
          )}

          {/* Invoices */}
          <Card id="billing-history" className="border border-border/80 shadow-xs bg-card rounded-2xl overflow-hidden scroll-mt-24">
              <CardHeader className="bg-muted/20 p-5 border-b border-border/60">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <History className="h-4 w-4 text-primary" />
                    <CardTitle className="text-sm font-bold tracking-tight text-foreground">Riwayat Tagihan & Transaksi</CardTitle>
                  </div>
                  <Badge variant="secondary" className="font-bold text-[10px] rounded-full">Faktur Terakhir</Badge>
                </div>
                <CardDescription className="text-[11px] mt-1">
                  Lunas: sudah dibayar. Menunggu pembayaran: belum dibayar, harus dibayar dalam {PAYMENT_WINDOW_HOURS} jam sejak order dibuat. Lewat itu, order otomatis kedaluwarsa dan dibatalkan.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {invoices.length === 0 ? (
                  <div className="text-center py-16 text-muted-foreground">
                    <CreditCard className="h-8 w-8 mx-auto mb-2 text-muted-foreground/30" />
                    <p className="font-bold text-xs text-foreground">Belum ada riwayat tagihan</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Faktur pembayaran akan tercatat di sini.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-border/60">
                    {invoices.map((inv) => {
                      const isPending = inv.isTransaction && inv.status === 'pending'
                      const isPaid = inv.status === 'paid'
                      const title = inv.planLabel || inv.plan || 'Pembayaran'
                      const typeLabel = BILLING_ITEM_LABEL[inv.itemType || 'plan'] || 'Pembayaran'
                      return (
                        <div key={inv.id} className="p-4 px-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between hover:bg-muted/30 transition-colors">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="w-9 h-9 shrink-0 rounded-xl border border-border/80 bg-muted/40 flex items-center justify-center text-primary">
                              <FileText className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-foreground break-words">{title}</p>
                              <p className="text-[10px] text-muted-foreground mt-0.5">
                                {typeLabel} &middot; {new Date(inv.createdAt).toLocaleDateString('id-ID')}
                                {inv.orderId && <> &middot; <span className="font-mono" title={inv.orderId}>{inv.orderId}</span></>}
                              </p>
                              {inv.isTransaction && inv.status === 'expired' && (
                                <p className="text-[11px] text-muted-foreground mt-1">Lewat batas waktu pembayaran. Order ini otomatis dibatalkan, tidak perlu tindakan.</p>
                              )}
                              {isPending && (
                                <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">
                                  {inv.payUrl || inv.itemType !== 'template'
                                    ? (inv.expiresAt ? `Belum dibayar. Bayar sebelum ${formatDeadline(inv.expiresAt)}, lewat itu otomatis dibatalkan.` : 'Belum dibayar.')
                                    : 'Belum dibayar dan link pembayarannya tidak tersimpan. Batalkan, lalu beli ulang.'}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 sm:gap-3 shrink-0 flex-wrap">
                            <span className="text-xs font-bold tabular-nums text-foreground mr-1">IDR {inv.amount.toLocaleString('id-ID')}</span>
                            <Badge className={cn(
                              "text-[10px] font-bold px-2.5 py-0.5 rounded-full border shadow-none",
                              BILLING_STATUS_STYLE[inv.status] || 'bg-muted border-border text-muted-foreground'
                            )}>
                              {BILLING_STATUS_LABEL[inv.status] || inv.status}
                            </Badge>
                            {isPending && inv.payUrl && (
                              <Button
                                size="sm"
                                className="rounded-xl h-8 px-3 text-xs font-bold shadow-xs"
                                onClick={() => window.open(inv.payUrl as string, '_blank', 'noopener,noreferrer')}
                              >
                                Lanjutkan Pembayaran
                              </Button>
                            )}
                            {isPending && !inv.payUrl && inv.itemType !== 'template' && (
                              <Button
                                size="sm"
                                className="rounded-xl h-8 px-3 text-xs font-bold shadow-xs"
                                onClick={() => router.push(`/dashboard/${tenantSlug}/subscriptions/checkout?plan=${inv.plan}&interval=year`)}
                              >
                                Lanjutkan Pembayaran
                              </Button>
                            )}
                            {isPending && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="rounded-xl h-8 px-3 text-xs font-bold"
                                onClick={() => setCancelTarget(inv)}
                              >
                                Batalkan
                              </Button>
                            )}
                            {isPaid && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 rounded-lg hover:bg-muted text-muted-foreground"
                                title="Unduh PDF Faktur"
                                onClick={() => generateInvoicePDF({
                                  orderId: inv.midtransInvoiceId || inv.id,
                                  amount: inv.amount,
                                  status: inv.status,
                                  date: new Date(inv.createdAt).toLocaleDateString('id-ID'),
                                  customerName: currentTenant?.name || "Workspace",
                                  planName: inv.planLabel || inv.plan || "SaCMS Cloud Pro",
                                  description: currentTenant?.name ? `Workspace ${currentTenant.name}` : undefined
                                })}
                              >
                                <Download className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <ConfirmDialog
              open={cancelTarget !== null}
              onOpenChange={(open) => { if (!open) setCancelTarget(null) }}
              title="Batalkan pembayaran ini?"
              description={cancelTarget
                ? `Order ${cancelTarget.orderId ?? ''} untuk "${cancelTarget.planLabel || cancelTarget.plan || 'pembayaran ini'}" akan dibatalkan. Kalau Anda sudah membayarnya, pembayaran tetap diproses dan tidak bisa dibatalkan.`
                : undefined}
              confirmLabel="Ya, Batalkan"
              cancelLabel="Tidak"
              variant="destructive"
              onConfirm={handleCancelTransaction}
            />

            </>
          )}

        </div>
      </div>
    </div>
  )
}

/** One purchasable add-on/top-up card — shared by the Storage and Add-on tabs. */
function AddonCard({ addon, tenantSlug, activeAddons, router, formatPrice }: {
  addon: any
  tenantSlug: string
  activeAddons: string[]
  router: ReturnType<typeof useRouter>
  formatPrice: (amount: number) => string
}) {
  return (
    <Card className="border border-border/80 bg-card/60 shadow-xs rounded-2xl overflow-hidden hover:border-primary/50 transition-all duration-200">
      <CardContent className="p-4">
        <div className="flex flex-col sm:flex-row justify-between gap-4">
          <div className="space-y-3 flex-1">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl border border-primary/20 bg-primary/10 flex items-center justify-center text-primary shrink-0">
                {addon.icon === 'Shield' && <Shield className="h-4 w-4" />}
                {addon.icon === 'ShieldCheck' && <ShieldCheck className="h-4 w-4" />}
                {addon.icon === 'Sparkles' && <Sparkles className="h-4 w-4" />}
                {addon.icon === 'Zap' && <Zap className="h-4 w-4" />}
                {addon.icon === 'Database' && <Database className="h-4 w-4" />}
                {addon.icon === 'Bot' && <Bot className="h-4 w-4" />}
                {addon.icon === 'HardDrive' && <HardDrive className="h-4 w-4" />}
                {addon.icon === 'FileText' && <FileText className="h-4 w-4" />}
                {addon.icon === 'Server' && <Server className="h-4 w-4" />}
                {!['Shield', 'ShieldCheck', 'Sparkles', 'Zap', 'Database', 'Bot', 'HardDrive', 'FileText', 'Server'].includes(addon.icon) && (
                  addon.name.toLowerCase().includes('backup') ? <History className="h-4 w-4" /> : <Package className="h-4 w-4" />
                )}
              </div>
              <div>
                <p className="text-sm font-bold tracking-tight text-foreground">{addon.name}</p>
                <p className="text-xs font-black text-primary">
                  {addon.priceLabel ? (
                    <span>{addon.priceLabel}</span>
                  ) : (
                    <>
                      {formatPrice(addon.price)}
                      <span className="text-[10px] text-muted-foreground font-normal ml-1">
                        {addon.billingPeriod === "month" || !addon.isTopup ? "/bulan" : "(Sekali Bayar)"}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {addon.features.map((feature: string) => (
                <li key={feature} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Check className="h-3 w-3 text-primary shrink-0" strokeWidth={2.5} /> {feature}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex sm:flex-col justify-end gap-2 shrink-0">
            {addon.priceLabel && addon.price === 0 ? (
              <Button
                variant="outline"
                disabled
                className="font-bold rounded-xl px-4 h-9 shadow-none text-xs border-border bg-muted/30 text-muted-foreground"
              >
                {addon.buttonText || "Termasuk"}
              </Button>
            ) : (
              <Button
                className={cn(
                  "font-bold rounded-xl px-4 h-9 shadow-xs text-xs",
                  !addon.isTopup && activeAddons.includes(addon.id)
                    ? "bg-muted text-muted-foreground cursor-default hover:bg-muted"
                    : "bg-primary hover:bg-primary/90 text-primary-foreground"
                )}
                onClick={() => {
                  if (!addon.isTopup && activeAddons.includes(addon.id)) return
                  const intervalQuery = addon.billingPeriod === "month" || !addon.isTopup ? "&interval=month" : ""
                  router.push(`/dashboard/${tenantSlug}/subscriptions/checkout?plan=${addon.id}${intervalQuery}`)
                }}
                disabled={!addon.isTopup && activeAddons.includes(addon.id)}
              >
                {!addon.isTopup && activeAddons.includes(addon.id) ? (
                  <span className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5" strokeWidth={3} /> Aktif</span>
                ) : (
                  addon.buttonText || "Beli Add-on"
                )}
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

type BillingServices = {
  storageAddons: { id: string; bytes: number; startsAt: string; expiresAt: string; renewed: boolean }[]
}

/** Paid monthly services (storage addons) of this workspace */
function ActiveServices({ tenantSlug, storageTiers }: { tenantSlug: string; storageTiers: any[] }) {
  const router = useRouter()
  const [services, setServices] = useState<BillingServices | null>(null)

  useEffect(() => {
    if (!tenantSlug) return
    fetch(`/api/tenant/${tenantSlug}/billing/services`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data && setServices(data))
      .catch(() => {})
  }, [tenantSlug])

  const hasStorageAddons = services?.storageAddons && services.storageAddons.length > 0

  if (!hasStorageAddons) return null
  const date = (value: string) => new Date(value).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })
  // Storage tiers are CMS-driven, not fixed ids — renew with whichever
  // currently-catalogued tier matches this row's byte size; if none match
  // (e.g. the tier was retired from the catalogue), fall back to letting
  // the user pick one from the grid below instead of a dead plan id.
  const matchingTierId = (bytes: number) => storageTiers.find((t) => t.amountUnits === bytes)?.id

  return (
    <Card className="border border-border/80 bg-card/60 shadow-xs rounded-2xl">
      <CardContent className="p-4 space-y-3">
        <p className="text-sm font-bold text-foreground">Layanan aktif workspace</p>

        {/* Storage Addons */}
        {services?.storageAddons.map((addon) => {
          const renewPlanId = matchingTierId(addon.bytes)
          return (
            <div key={addon.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold text-foreground">Extra Storage {Math.round(addon.bytes / 1024 ** 3)} GB</p>
                <p className="text-muted-foreground">Berlaku {date(addon.startsAt)} – {date(addon.expiresAt)}</p>
              </div>
              {addon.renewed ? (
                <span className="text-muted-foreground">Sudah diperpanjang</span>
              ) : (
                <Button
                  size="sm"
                  className="rounded-xl h-8 text-xs"
                  onClick={() => router.push(
                    renewPlanId
                      ? `/dashboard/${tenantSlug}/subscriptions/checkout?plan=${renewPlanId}&renew=${addon.id}`
                      : `/dashboard/${tenantSlug}/subscriptions?tab=storage`
                  )}
                >
                  Perpanjang
                </Button>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
