"use client"

import { useState, useEffect } from "react"
import { useSession } from "next-auth/react"
import { Check, Loader2, UserPlus, X, Shield, Clock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { toast } from "@/hooks/use-toast"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { isPlatformStaff } from "@/lib/platform-roles"

interface Member {
  id: string
  userId: string
  role: string
  user: {
    id: string
    name: string | null
    email: string
    image: string | null
  }
}

interface Reviewer {
  reviewerId: string
  reviewerName: string | null
  status: string
  order: number
}

interface ReviewerAssignmentProps {
  tenantSlug: string
  entryId: string
  entryStatus: string
  onDecisionComplete?: () => void | Promise<void>
}

export function ReviewerAssignment({ tenantSlug, entryId, entryStatus, onDecisionComplete }: ReviewerAssignmentProps) {
  const { data: session } = useSession()
  const { confirm, dialog: confirmDialog } = useConfirm()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [comment, setComment] = useState("")
  const [members, setMembers] = useState<Member[]>([])
  const [reviewers, setReviewers] = useState<Reviewer[]>([])

  const tenantMembership = session?.user?.tenants?.find((tenant) => tenant.slug === tenantSlug || tenant.id === tenantSlug)
  const effectiveRole = isPlatformStaff(session?.user?.role) ? "owner" : tenantMembership?.role
  const canManageReviewers =
    (effectiveRole === "owner" || effectiveRole === "admin") &&
    ["DRAFT", "IN_REVIEW"].includes(entryStatus)
  const currentReviewer = [...reviewers]
    .sort((a, b) => a.order - b.order)
    .find((reviewer) => reviewer.status === "pending")
  const canReview =
    entryStatus === "IN_REVIEW" &&
    currentReviewer?.reviewerId === session?.user?.id

  useEffect(() => {
    const controller = new AbortController()
    const fetchData = async () => {
      try {
        const [membersRes, reviewersRes] = await Promise.all([
          canManageReviewers
            ? fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/members`, { signal: controller.signal })
            : Promise.resolve(null),
          fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/workflow/reviewers?entryId=${encodeURIComponent(entryId)}`, { signal: controller.signal }),
        ])

        if (controller.signal.aborted) return
        if (membersRes && membersRes.ok) {
          const data = await membersRes.json()
          setMembers(data.members || [])
        }
        if (reviewersRes.ok) {
          const data = await reviewersRes.json()
          setReviewers(data.reviewers || [])
        }
        if (!reviewersRes.ok) {
          toast({ variant: "destructive", title: "Gagal Memuat Peninjau", description: "Tidak dapat mengambil daftar peninjau." })
        }
      } catch (err) {
        if (controller.signal.aborted) return
        console.error("Failed to load workflow data:", err)
        toast({ variant: "destructive", title: "Gagal Memuat Alur Peninjauan" })
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void fetchData()
    return () => controller.abort()
  }, [tenantSlug, entryId, canManageReviewers])

  const handleAddReviewer = async (member: Member) => {
    if (reviewers.some(r => r.reviewerId === member.userId)) {
      toast({ title: "Sudah Ditambahkan", description: "Pengguna ini telah menjadi peninjau." })
      return
    }

    setSaving(true)
    try {
      const newReviewer: Reviewer = {
        reviewerId: member.userId,
        reviewerName: member.user.name || member.user.email,
        status: "pending",
        order: reviewers.length
      }
      
      const updatedReviewers = [...reviewers, newReviewer]
      
      const res = await fetch(`/api/tenant/${tenantSlug}/workflow/reviewers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId, reviewers: updatedReviewers.map(r => ({ userId: r.reviewerId, name: r.reviewerName })) })
      })

      if (res.ok) {
        setReviewers(updatedReviewers)
        toast({ title: "Peninjau Ditambahkan" })
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ variant: "destructive", title: "Gagal Menambahkan Peninjau", description: data.error })
      }
    } catch (err) {
      toast({ variant: "destructive", title: "Gagal Menambahkan Peninjau" })
    } finally {
      setSaving(false)
    }
  }

  const handleRemoveReviewer = async (reviewer: Reviewer) => {
    if (
      !(await confirm({
        title: `Hapus ${reviewer.reviewerName || "peninjau"} dari daftar peninjau?`,
        description: "Urutan peninjauan yang tersisa akan disesuaikan secara otomatis.",
        confirmLabel: "Hapus Peninjau",
        variant: "destructive",
      }))
    ) {
      return
    }
    setSaving(true)
    try {
      const updatedReviewers = reviewers.filter(r => r.reviewerId !== reviewer.reviewerId)
        .map((r, idx) => ({ ...r, order: idx }))

      const res = await fetch(`/api/tenant/${tenantSlug}/workflow/reviewers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId, reviewers: updatedReviewers.map(r => ({ userId: r.reviewerId, name: r.reviewerName })) })
      })

      if (res.ok) {
        setReviewers(updatedReviewers)
        toast({ title: "Peninjau Dihapus" })
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ variant: "destructive", title: "Gagal Menghapus Peninjau", description: data.error })
      }
    } catch (err) {
      toast({ variant: "destructive", title: "Gagal Menghapus Peninjau" })
    } finally {
      setSaving(false)
    }
  }

  const handleDecision = async (decision: "approved" | "rejected") => {
    setSaving(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/workflow/reviewers`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId, decision, comment }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast({ variant: "destructive", title: "Gagal Meninjau", description: data.error })
        return
      }

      setReviewers((current) =>
        current.map((reviewer) =>
          reviewer.reviewerId === session?.user?.id
            ? { ...reviewer, status: decision }
            : reviewer
        )
      )
      setComment("")
      toast({ title: decision === "approved" ? "Konten Disetujui" : "Permintaan Perubahan Dikirim" })
      await onDecisionComplete?.()
    } catch {
      toast({ variant: "destructive", title: "Gagal Meninjau" })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="p-4 flex justify-center"><Loader2 className="h-4 w-4 animate-spin" /></div>

  const availableMembers = members.filter(
    (m) => m.role !== "viewer" && !reviewers.some((r) => r.reviewerId === m.userId),
  )

  return (
    <>
    {confirmDialog}
    <Card className="border border-border/80 shadow-xs bg-card rounded-2xl overflow-hidden">
      <CardHeader className="p-4 pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-xs font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
            <Shield className="h-3.5 w-3.5 text-primary" /> Alur Peninjauan (Workflow)
          </CardTitle>
          {canManageReviewers && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Tambah peninjau" className="h-7 w-7 rounded-xl hover:bg-muted" disabled={saving}>
                <UserPlus className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 rounded-xl border border-border bg-card shadow-lg">
              {availableMembers.length === 0 ? (
                <div className="px-3 py-2 text-xs text-muted-foreground italic">
                  Semua anggota yang memenuhi syarat sudah ditugaskan.
                </div>
              ) : (
                availableMembers.map((m) => (
                  <DropdownMenuItem key={m.id} onClick={() => handleAddReviewer(m)} className="text-xs font-semibold rounded-lg hover:bg-muted cursor-pointer">
                    {m.user.name || m.user.email}
                  </DropdownMenuItem>
                ))
              )}
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
      </CardHeader>
      <CardContent className="p-4 pt-2 space-y-3">
        {reviewers.length === 0 ? (
          <p className="text-[10px] text-muted-foreground italic">Belum ada peninjau yang ditugaskan. Persetujuan langsung diizinkan.</p>
        ) : (
          <div className="space-y-2">
            {[...reviewers].sort((a, b) => a.order - b.order).map((r, idx) => (
              <div key={r.reviewerId} className="flex items-center justify-between gap-2 p-2 bg-muted/30 border border-border/60 rounded-xl group">
                <div className="flex items-center gap-2 overflow-hidden">
                  <div className="flex-shrink-0 w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-black text-primary border border-primary/20">
                    {idx + 1}
                  </div>
                  <span className="text-[11px] font-bold truncate">{r.reviewerName}</span>
                </div>
                <div className="flex items-center gap-1">
                  {r.status === 'approved' ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : r.status === 'rejected' ? (
                    <X className="h-3 w-3 text-destructive" />
                  ) : (
                    <Clock className="h-3 w-3 text-muted-foreground" />
                  )}
                  {canManageReviewers && <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Hapus peninjau ${r.reviewerName || ""}`}
                    className="h-5 w-5 rounded-lg opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 hover:text-destructive transition-opacity"
                    onClick={() => handleRemoveReviewer(r)}
                    disabled={saving}
                  >
                    <X className="h-3 w-3" />
                  </Button>}
                </div>
              </div>
            ))}
          </div>
        )}

        {canReview && (
          <div className="space-y-2 border-t border-border/60 pt-3">
            <p className="text-[10px] font-black uppercase tracking-widest text-primary">
              Giliran Peninjauan Anda
            </p>
            <Textarea
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              placeholder="Catatan peninjauan opsional"
              maxLength={2000}
              className="min-h-20 rounded-xl text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                className="rounded-xl text-xs font-semibold"
                disabled={saving}
                onClick={() => handleDecision("rejected")}
              >
                <X className="mr-1.5 h-3.5 w-3.5 text-destructive" /> Minta Perubahan
              </Button>
              <Button
                type="button"
                className="rounded-xl text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/90"
                disabled={saving}
                onClick={() => handleDecision("approved")}
              >
                <Check className="mr-1.5 h-3.5 w-3.5" /> Setujui
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
    </>
  )
}
