"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useSession } from "next-auth/react"
import { Handshake, Plus, Loader2, Search, RefreshCw, TrendingUp, Trophy, Layers } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { formatRupiah } from "@/lib/utils"
import { ProposalKanbanBoard } from "@/components/admin/proposals/proposal-kanban-board"
import { ProposalCreateDialog } from "@/components/admin/proposals/proposal-create-dialog"
import {
  ProposalDetailDialog,
  type ProposalStaffOption,
} from "@/components/admin/proposals/proposal-detail-dialog"
import type { Proposal } from "@/components/admin/proposals/types"
import type { ProposalStage } from "@/lib/proposal-stages"

export default function ProposalsPage() {
  const { data: session } = useSession()
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [proposals, setProposals] = useState<Proposal[]>([])
  const [staffMembers, setStaffMembers] = useState<ProposalStaffOption[]>([])
  const [search, setSearch] = useState("")
  const [ownerFilter, setOwnerFilter] = useState("all")
  const [createOpen, setCreateOpen] = useState(false)
  const [detailProposal, setDetailProposal] = useState<Proposal | null>(null)

  const fetchProposals = useCallback(
    async (signal?: AbortSignal) => {
      setRefreshing(true)
      try {
        const res = await fetch("/api/admin/proposals", { signal })
        const body = await res.json().catch(() => ({}))
        if (res.ok) {
          setProposals(body.proposals || [])
          setStaffMembers(body.staffMembers || [])
        } else {
          toast({
            variant: "destructive",
            title: "Gagal Memuat Penawaran",
            description: body.error,
          })
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return
        toast({ variant: "destructive", title: "Gagal Memuat Penawaran" })
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [toast]
  )

  useEffect(() => {
    const controller = new AbortController()
    fetchProposals(controller.signal)
    return () => controller.abort()
  }, [fetchProposals])

  const handleStageChange = async (
    id: string,
    stage: ProposalStage,
    lostReason?: string
  ): Promise<boolean> => {
    const previous = proposals
    setProposals((prev) => prev.map((p) => (p.id === id ? { ...p, stage } : p)))
    try {
      const res = await fetch(`/api/admin/proposals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage, ...(lostReason ? { lostReason } : {}) }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setProposals(previous)
        toast({ variant: "destructive", title: "Gagal Mengubah Stage", description: body.error })
        return false
      }
      setProposals((prev) => prev.map((p) => (p.id === id ? { ...p, ...body.proposal } : p)))
      setDetailProposal((prev) => (prev && prev.id === id ? { ...prev, ...body.proposal } : prev))
      return true
    } catch {
      setProposals(previous)
      toast({ variant: "destructive", title: "Terjadi Kesalahan" })
      return false
    }
  }

  const handleCreated = (proposal: Proposal) => {
    setProposals((prev) => [proposal, ...prev])
  }

  const handleUpdated = (proposal: Proposal) => {
    setProposals((prev) => prev.map((p) => (p.id === proposal.id ? { ...p, ...proposal } : p)))
    setDetailProposal((prev) => (prev && prev.id === proposal.id ? { ...prev, ...proposal } : prev))
  }

  const handleDeleted = (id: string) => {
    setProposals((prev) => prev.filter((p) => p.id !== id))
    setDetailProposal(null)
  }

  const filteredProposals = useMemo(() => {
    const q = search.trim().toLowerCase()
    return proposals.filter((p) => {
      if (ownerFilter === "mine" && p.assignedToId !== session?.user?.id) return false
      if (ownerFilter === "unassigned" && p.assignedToId) return false
      if (!q) return true
      return (
        p.institutionName.toLowerCase().includes(q) ||
        (p.institutionType || "").toLowerCase().includes(q) ||
        (p.contactName || "").toLowerCase().includes(q) ||
        (p.contactEmail || "").toLowerCase().includes(q)
      )
    })
  }, [proposals, search, ownerFilter, session?.user?.id])

  const pipelineStats = useMemo(() => {
    const activeValue = proposals
      .filter((p) => p.stage !== "won" && p.stage !== "lost")
      .reduce((acc, p) => acc + (p.estimatedValueIdr || 0), 0)
    const wonList = proposals.filter((p) => p.stage === "won")
    const wonValue = wonList.reduce((acc, p) => acc + (p.estimatedValueIdr || 0), 0)
    const closedTotal = wonList.length + proposals.filter((p) => p.stage === "lost").length
    const winRate = closedTotal > 0 ? Math.round((wonList.length / closedTotal) * 100) : 0
    return { activeValue, wonValue, wonCount: wonList.length, winRate }
  }, [proposals])

  return (
    <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
            <Handshake className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-black tracking-tight text-foreground">Penawaran</h1>
              <Badge variant="outline" className="text-[10px] font-bold">
                {proposals.length} Total
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Pipeline penawaran kerja sama ke instansi — UMKM, sekolah, pemerintah, dan lainnya.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchProposals()}
            disabled={refreshing}
            className="rounded-xl font-bold h-9 text-xs border-border/80"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${refreshing ? "animate-spin" : ""}`} />
            Muat Ulang
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)} className="rounded-xl font-bold h-9 text-xs">
            <Plus className="h-4 w-4 mr-1.5" /> Penawaran Baru
          </Button>
        </div>
      </div>

      {/* Pipeline Summary KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Pipeline Aktif</p>
            <p className="text-lg font-black text-foreground mt-0.5">{formatRupiah(pipelineStats.activeValue)}</p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <Layers className="h-4 w-4" />
          </div>
        </Card>
        <Card className="rounded-2xl border border-emerald-500/20 bg-card p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Nilai Deal Won ({pipelineStats.wonCount})
            </p>
            <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
              {formatRupiah(pipelineStats.wonValue)}
            </p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Trophy className="h-4 w-4" />
          </div>
        </Card>
        <Card className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Win Rate</p>
            <p className="text-lg font-black text-foreground mt-0.5">{pipelineStats.winRate}%</p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <TrendingUp className="h-4 w-4" />
          </div>
        </Card>
      </div>

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Cari instansi, jenis, nama kontak, atau email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 rounded-xl text-xs bg-muted/20 border-border/80"
          />
        </div>
        <Select value={ownerFilter} onValueChange={setOwnerFilter}>
          <SelectTrigger className="w-full sm:w-[190px] h-9 rounded-xl text-xs border-border/80">
            <SelectValue placeholder="Filter PIC" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua Penawaran</SelectItem>
            <SelectItem value="mine">Ditugaskan ke Saya</SelectItem>
            <SelectItem value="unassigned">Belum Ada PIC</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <ProposalKanbanBoard
          proposals={filteredProposals}
          onOpenDetail={setDetailProposal}
          onStageChange={handleStageChange}
        />
      )}

      <ProposalCreateDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={handleCreated} />
      <ProposalDetailDialog
        proposal={detailProposal}
        staffMembers={staffMembers}
        onOpenChange={(open) => !open && setDetailProposal(null)}
        onUpdated={handleUpdated}
        onDeleted={handleDeleted}
        onStageChange={handleStageChange}
      />
    </div>
  )
}
