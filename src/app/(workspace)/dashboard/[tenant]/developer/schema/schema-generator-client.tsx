"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
import { useToast } from "@/hooks/use-toast"
import {
  Sparkles, Maximize2, Plug, Database, Loader2, X,
  Lock, LockOpen, RotateCcw, AlertTriangle, RefreshCw,
} from "lucide-react"
import { SchemaStep } from "./schema-step"
import { SchemaDiagram, type SchemaExport } from "@/components/ai-builder/schema-diagram"

interface SchemaGeneratorClientProps {
  tenantSlug: string
  hasSchema: boolean
  existingSchemaSummary: {
    contentTypes: Array<{ name: string; slug: string; fieldCount: number }>
    singleTypes: Array<{ name: string; slug: string; fieldCount: number }>
  }
  initialFinalized: boolean
  /** This workspace's own staff role for the signed-in user (owner/admin/editor/...) — gates the "Reset & Pilih Template Lain" banner to owner only. */
  currentRole: string
  /** The SaCMS Global workspace: its schema is shared platform structure, so reset is not offered. */
  isGlobal?: boolean
}

const EMPTY_SCHEMA: SchemaExport = { contentTypes: [], singleTypes: [], components: [] }

export function SchemaGeneratorClient({
  tenantSlug,
  hasSchema,
  existingSchemaSummary,
  initialFinalized,
  currentRole,
  isGlobal = false,
}: SchemaGeneratorClientProps) {
  const router = useRouter()
  const { toast } = useToast()
  const [refreshKey, setRefreshKey] = useState(0)
  const [showGenerator, setShowGenerator] = useState(false)
  const [showFullscreenDiagram, setShowFullscreenDiagram] = useState(false)
  const [schema, setSchema] = useState<SchemaExport>(EMPTY_SCHEMA)
  const [schemaLoaded, setSchemaLoaded] = useState(false)
  const [schemaError, setSchemaError] = useState<string | null>(null)

  // Draft/Final lock — enforced server-side on every dashboard-facing
  // schema mutation (content-types/single-types/components actions +
  // import-schema + delete-schema). MCP bypasses it entirely (see
  // src/lib/schema-lock.ts) since it never calls those same actions.
  const [finalized, setFinalized] = useState(initialFinalized)
  const [isTogglingLock, setIsTogglingLock] = useState(false)

  const [confirmResetOpen, setConfirmResetOpen] = useState(false)
  const [resetConfirmText, setResetConfirmText] = useState("")
  const [isResetting, setIsResetting] = useState(false)

  // Reset = delete every Content Type, Single Type and Component this
  // workspace owns (the delete-schema route; fields and entries cascade).
  const handleResetSchema = async () => {
    setIsResetting(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/delete-schema`, { method: "POST" })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || "Gagal mereset schema")
      toast({ title: "Schema Direset", description: "Semua schema dihapus dan schema starter default sudah dimuat ulang." })
      setConfirmResetOpen(false)
      setFinalized(true)
      setRefreshKey((k) => k + 1)
      router.refresh()
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Mereset Schema", description: err.message })
    } finally {
      setIsResetting(false)
    }
  }

  useEffect(() => {
    // The Website Template gallery moved to its own page in the workspace sidebar.
    if (new URLSearchParams(window.location.search).get("tab") === "website-templates") {
      router.replace(`/dashboard/${tenantSlug}/website-templates`)
    }
  }, [router, tenantSlug])

  useEffect(() => {
    let cancelled = false
    setSchemaError(null)
    fetch(`/api/tenant/${tenantSlug}/ai-builder/export-schema`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Gagal memuat skema"))))
      .then((data: SchemaExport) => {
        if (!cancelled) {
          setSchema(data)
          setSchemaLoaded(true)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSchemaError(err instanceof Error ? err.message : "Gagal memuat diagram skema.")
          setSchemaLoaded(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [tenantSlug, refreshKey])

  const onSchemaReady = () => {
    setRefreshKey((k) => k + 1)
    setShowGenerator(false)
    router.refresh()
  }

  const liveSchemaSummary = schemaLoaded
    ? {
        contentTypes: (schema.contentTypes || []).map((ct) => ({
          name: ct.name,
          slug: ct.slug,
          fieldCount: ct.fields?.length || 0,
        })),
        singleTypes: (schema.singleTypes || []).map((st) => ({
          name: st.name,
          slug: st.slug,
          fieldCount: st.fields?.length || 0,
        })),
      }
    : existingSchemaSummary

  const liveHasSchema = schemaLoaded
    ? ((liveSchemaSummary.contentTypes.length > 0 || liveSchemaSummary.singleTypes.length > 0) &&
        !(
          liveSchemaSummary.contentTypes.length > 0 &&
          liveSchemaSummary.singleTypes.length === 0 &&
          liveSchemaSummary.contentTypes.every((ct) => ct.slug === "services" || ct.slug === "articles")
        ))
    : hasSchema

  const handleToggleLock = async () => {
    setIsTogglingLock(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/schema-status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ finalized: !finalized }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || "Gagal mengubah status schema")
      setFinalized(data.finalized)
      toast({
        title: data.finalized ? "Schema Dipublish" : "Dikembalikan ke Draft",
        description: data.finalized
          ? "Schema sekarang final — tidak bisa diubah manual dari dashboard sampai dikembalikan ke draft. Server MCP tetap bisa mengelola schema seperti biasa."
          : "Schema bisa diedit manual lagi dari dashboard.",
      })
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal", description: err.message })
    } finally {
      setIsTogglingLock(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* ── App-shell header ── */}
      <header className="flex min-h-12 flex-wrap shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Database className="size-4 shrink-0 text-primary" />
          <h1 className="min-w-0 truncate text-sm font-medium">
            SaCMS AI Schema Generator
            <Badge variant="outline" className="ml-2 bg-primary/10 text-primary border-primary/20 text-[10px] font-bold px-2 py-0.5 rounded-full align-middle">
              Beta
            </Badge>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <>
            <Badge
              variant="outline"
              className={
                finalized
                  ? "gap-1 text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                  : "gap-1 text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
              }
            >
              {finalized ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
              {finalized ? "Final" : "Draft"}
            </Badge>
            {finalized ? (
              <Button
                size="sm"
                variant="outline"
                onClick={handleToggleLock}
                disabled={isTogglingLock}
                className="h-8 gap-1.5 text-xs font-bold"
              >
                {isTogglingLock ? <Loader2 className="size-3.5 animate-spin" /> : <LockOpen className="size-3.5" />}
                Kembalikan ke Draft
              </Button>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleToggleLock}
                  disabled={isTogglingLock}
                  className="h-8 gap-1.5 text-xs font-bold"
                >
                  {isTogglingLock ? <Loader2 className="size-3.5 animate-spin" /> : <Lock className="size-3.5" />}
                  Kunci / Finalkan
                </Button>
                {!isGlobal && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setResetConfirmText("")
                      setConfirmResetOpen(true)
                    }}
                    className="h-8 gap-1.5 text-xs font-bold text-destructive border-destructive/40 hover:bg-destructive/10"
                  >
                    <RotateCcw className="size-3.5" />
                    Reset Schema
                  </Button>
                )}
              </>
            )}
        </>
        <Button
          size="sm"
          variant="outline"
          onClick={() => router.push(`/dashboard/${tenantSlug}/developer/mcp`)}
          className="h-8 gap-1.5 text-xs font-bold"
        >
          <Plug className="size-3.5" /> Sambungkan ke MCP
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <span tabIndex={0} className="inline-flex">
              <Button
                size="sm"
                onClick={() => setShowGenerator(true)}
                disabled={finalized}
                className="h-8 gap-1.5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50"
              >
                <Sparkles className="size-3.5" /> AI Schema Generator
              </Button>
            </span>
          </TooltipTrigger>
          {finalized && <TooltipContent>Kembalikan schema ke Draft dulu untuk pakai AI Schema Generator</TooltipContent>}
        </Tooltip>
        </div>
      </header>

      <Dialog
        open={confirmResetOpen}
        onOpenChange={(open) => {
          setConfirmResetOpen(open)
          if (!open) setResetConfirmText("")
        }}
      >
        <DialogContent className="rounded-2xl border border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-destructive flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Reset schema workspace ini?
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
              Semua Content Type, Single Type, dan Component beserta isinya (fields dan content entries) akan dihapus permanen, lalu schema starter default dimuat ulang. Tindakan ini tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="confirm-reset-schema" className="text-xs font-semibold text-foreground">
              Ketik <code className="font-mono font-bold text-destructive px-1 py-0.5 rounded bg-destructive/10">RESET</code> untuk melanjutkan
            </Label>
            <Input
              id="confirm-reset-schema"
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder="RESET"
              autoComplete="off"
              className="font-mono text-xs h-9 rounded-xl"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl text-xs font-semibold"
              onClick={() => setConfirmResetOpen(false)}
              disabled={isResetting}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              size="sm"
              className="rounded-xl text-xs font-bold"
              disabled={isResetting || resetConfirmText.trim().toUpperCase() !== "RESET"}
              onClick={handleResetSchema}
            >
              {isResetting ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Mereset...
                </>
              ) : (
                "Hapus & Reset"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Full-width tabbed workspace ── */}
      <div className="flex min-h-0 flex-1 flex-col p-4 md:p-5">
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex items-center justify-between gap-3 shrink-0">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
              <Database className="h-4 w-4" /> Diagram Schema
            </h2>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowFullscreenDiagram(true)}
              className="h-7 rounded-lg text-[11px] font-bold gap-1.5"
            >
              <Maximize2 className="h-3 w-3" /> Full Screen
            </Button>
          </div>
          <div className="flex-1 min-h-[480px] rounded-2xl border border-border/80 bg-muted/10 overflow-hidden">
            {!schemaLoaded ? (
              <div className="flex h-full min-h-[480px] flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                <span>Memuat diagram skema...</span>
              </div>
            ) : schemaError ? (
              <div className="flex h-full min-h-[480px] flex-col items-center justify-center gap-3 p-6 text-center">
                <AlertTriangle className="h-7 w-7 text-destructive" />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-foreground">Gagal Memuat Diagram Schema</p>
                  <p className="text-[11px] text-muted-foreground max-w-sm">{schemaError}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs rounded-xl"
                  onClick={() => {
                    setSchemaLoaded(false)
                    setRefreshKey((k) => k + 1)
                  }}
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Coba Lagi
                </Button>
              </div>
            ) : (
              <SchemaDiagram data={schema} height="100%" />
            )}
          </div>
        </div>
      </div>

      {/* ── AI Schema Generator — half-screen side panel, not a full overlay, so the Diagram Schema tab stays visible on the other half ── */}
      <DialogPrimitive.Root open={showGenerator} onOpenChange={setShowGenerator}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-transparent" />
          <DialogPrimitive.Content
            className="fixed inset-y-0 right-0 z-50 flex h-full w-full flex-col border-l border-border bg-card shadow-2xl duration-300 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:w-1/2"
          >
            <DialogPrimitive.Title className="sr-only">AI Schema Generator</DialogPrimitive.Title>
            <div className="flex items-center gap-2.5 border-b border-border/70 bg-gradient-to-r from-violet-500/10 via-primary/5 to-transparent px-5 py-4 shrink-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center text-white shrink-0">
                <Sparkles className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-black text-foreground leading-tight">AI Schema Generator</p>
                <p className="text-[11px] text-muted-foreground truncate">Jelaskan bisnis Anda atau upload dokumen referensi — AI merancang struktur CMS lengkap</p>
              </div>
              <DialogPrimitive.Close
                aria-label="Tutup"
                className="shrink-0 rounded-lg p-1.5 text-muted-foreground opacity-70 transition-all hover:opacity-100 hover:bg-muted focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:outline-hidden cursor-pointer"
              >
                <X className="size-4" />
              </DialogPrimitive.Close>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              <SchemaStep
                tenantSlug={tenantSlug}
                hasSchema={liveHasSchema}
                existingSchemaSummary={liveSchemaSummary}
                onSchemaReady={onSchemaReady}
              />
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      {/* ── Fullscreen Diagram Preview Modal ── */}
      <Dialog open={showFullscreenDiagram} onOpenChange={setShowFullscreenDiagram}>
        <DialogContent className="max-w-none w-screen h-screen sm:max-w-none top-0 left-0 translate-x-0 translate-y-0 rounded-none p-0 gap-0 flex flex-col">
          <DialogTitle className="sr-only">Diagram Schema — Preview Full Screen</DialogTitle>
          <div className="flex items-center justify-between px-5 py-3 border-b border-border/60 shrink-0">
            <h2 className="text-sm font-bold text-foreground">Diagram Schema</h2>
          </div>
          <div className="flex-1 min-h-0 p-4">
            <SchemaDiagram data={schema} height="100%" />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
