"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useSession } from "next-auth/react"
import { Plus, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { EMPTY_COMPANY_PROFILE, rupiah, type CompanyProfile } from "@/lib/proposal-document"
import { CompanyProfileDialog } from "@/components/admin/proposals/company-profile-dialog"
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
  const [company, setCompany] = useState<CompanyProfile>(EMPTY_COMPANY_PROFILE)
  const [companyOpen, setCompanyOpen] = useState(false)
  const [lostId, setLostId] = useState<string | null>(null)
  const [lostReason, setLostReason] = useState("")

  const fetchProposals = useCallback(
    async (signal?: AbortSignal) => {
      setRefreshing(true)
      try {
        const [res, companyRes] = await Promise.all([
          fetch("/api/admin/proposals", { signal }),
          fetch("/api/admin/proposals/company-profile", { signal }),
        ])
        if (companyRes.ok) setCompany((await companyRes.json()).profile)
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
        toast({ variant: "destructive", title: "Gagal Mengubah Tahap", description: body.error })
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

  const requestStageChange = (id: string, stage: ProposalStage) => {
    if (stage === "lost") {
      setLostReason("")
      setLostId(id)
    } else {
      void handleStageChange(id, stage)
    }
  }

  const confirmLost = async () => {
    if (lostId && (await handleStageChange(lostId, "lost", lostReason.trim() || undefined))) setLostId(null)
  }

  const handleCreated = (proposal: Proposal) => {
    setProposals((prev) => [proposal, ...prev])
    setDetailProposal(proposal)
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
        (p.contactEmail || "").toLowerCase().includes(q) ||
        (p.letterNumber || "").toLowerCase().includes(q)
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
    const winRate = closedTotal > 0 ? Math.round((wonList.length / closedTotal) * 100) : null
    return { activeValue, wonValue, wonCount: wonList.length, winRate }
  }, [proposals])

  return (
    <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Penawaran</h1>
          <p className="text-sm text-muted-foreground">
            Surat penawaran untuk pemerintah, sekolah, usaha, agensi, dan perorangan.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => fetchProposals()} disabled={refreshing} aria-label="Muat ulang">
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          </Button>
          <Button variant="outline" onClick={() => setCompanyOpen(true)} disabled={loading}>
            Identitas perusahaan
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Penawaran baru
          </Button>
        </div>
      </div>

      {!loading && (!company.legalName || !company.address || !company.signerName) && (
        <p className="rounded-md border px-3 py-2 text-sm">
          Identitas perusahaan belum lengkap. Surat belum bisa diterbitkan sampai nama resmi, alamat, dan penanda tangan diisi.
        </p>
      )}

      <dl className="grid gap-x-8 gap-y-3 border-y py-4 sm:grid-cols-3">
        <div>
          <dt className="text-sm text-muted-foreground">Nilai yang sedang ditawarkan</dt>
          <dd className="text-lg font-semibold tabular-nums">{rupiah(pipelineStats.activeValue)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Nilai kontrak ({pipelineStats.wonCount})</dt>
          <dd className="text-lg font-semibold tabular-nums">{rupiah(pipelineStats.wonValue)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Penawaran yang menjadi kontrak</dt>
          <dd className="text-lg font-semibold tabular-nums">
            {pipelineStats.winRate === null ? "Belum ada data" : `${pipelineStats.winRate}%`}
          </dd>
        </div>
      </dl>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Input
          type="search"
          aria-label="Cari penawaran"
          placeholder="Cari klien, kontak, atau nomor surat"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sm:max-w-sm"
        />
        <Select value={ownerFilter} onValueChange={setOwnerFilter}>
          <SelectTrigger className="w-full sm:w-52" aria-label="Penanggung jawab">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua penawaran</SelectItem>
            <SelectItem value="mine">Tanggung jawab saya</SelectItem>
            <SelectItem value="unassigned">Belum ada penanggung jawab</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <p className="py-16 text-center text-sm text-muted-foreground">Memuat penawaran...</p>
      ) : (
        <ProposalKanbanBoard
          proposals={filteredProposals}
          onOpenDetail={setDetailProposal}
          onStageChange={requestStageChange}
        />
      )}

      <ProposalCreateDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={handleCreated} />
      <ProposalDetailDialog
        proposal={detailProposal}
        company={company}
        staffMembers={staffMembers}
        onOpenChange={(open) => !open && setDetailProposal(null)}
        onUpdated={handleUpdated}
        onDeleted={handleDeleted}
        onStageChange={requestStageChange}
      />
      {companyOpen && (
        <CompanyProfileDialog
          profile={company}
          canEdit={session?.user?.role === "super_admin"}
          onClose={() => setCompanyOpen(false)}
          onSaved={setCompany}
        />
      )}
      <Dialog open={lostId !== null} onOpenChange={(open) => !open && setLostId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold">Penawaran tidak berlanjut</DialogTitle>
            <DialogDescription>Catat alasannya untuk bahan evaluasi tim. Boleh dikosongkan.</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Alasan"
            rows={3}
            maxLength={1000}
            value={lostReason}
            onChange={(e) => setLostReason(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setLostId(null)}>
              Batal
            </Button>
            <Button onClick={confirmLost}>Simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
