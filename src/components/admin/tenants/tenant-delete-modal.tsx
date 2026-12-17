"use client"

import { useEffect, useState } from "react"
import { AlertTriangle, Loader2, Trash2, Users, Database, ImageIcon, Key, CreditCard } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Tenant } from "@/hooks/admin/use-admin-tenants"

interface TenantDeleteModalProps {
  isOpen: boolean
  onOpenChange?: (open: boolean) => void
  onClose?: () => void
  tenant: Tenant | null
  confirmation: string
  setConfirmation: (text: string) => void
  onConfirm: (forceDelete: boolean) => void
  isSubmitting: boolean
}

export function TenantDeleteModal({
  isOpen,
  onOpenChange,
  onClose,
  tenant,
  confirmation,
  setConfirmation,
  onConfirm,
  isSubmitting,
}: TenantDeleteModalProps) {
  const [forceAck, setForceAck] = useState(false)

  useEffect(() => {
    setForceAck(false)
  }, [isOpen, tenant?.id])

  if (!tenant) return null

  const handleClose = (open: boolean) => {
    if (isSubmitting) return
    if (!open) {
      if (onClose) onClose()
      if (onOpenChange) onOpenChange(false)
    } else {
      if (onOpenChange) onOpenChange(true)
    }
  }

  const normalizedInput = confirmation.trim().toLowerCase()
  const isValidConfirmation =
    Boolean(normalizedInput) &&
    (normalizedInput === tenant.name.trim().toLowerCase() ||
      normalizedInput === tenant.id.trim().toLowerCase() ||
      normalizedInput === (tenant.slug || "").trim().toLowerCase())

  const activePaidSub = tenant.subscriptions?.find((s) => s.status === "active" && s.plan !== "free")
  const memberCount = tenant._count?.members ?? 0
  const contentTypeCount =
    tenant._count?.contentTypes ??
    (tenant._count?.contentTypeAssignments ?? 0) + (tenant._count?.componentAssignments ?? 0)
  const mediaCount = tenant._count?.media ?? 0
  const apiTokenCount = tenant._count?.apiTokens ?? 0

  const canSubmit = isValidConfirmation && (!activePaidSub || forceAck) && !isSubmitting

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-lg p-6">
        <DialogHeader className="space-y-2">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-lg bg-destructive/10 border border-destructive/20 flex items-center justify-center text-destructive shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-destructive">
                Hapus Workspace Permanen
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Tindakan ini tidak dapat dibatalkan. Seluruh data, proyek Vercel, routing domain, dan storage workspace akan dihapus.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="rounded-lg border border-border bg-muted/30 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-sm text-foreground truncate">{tenant.name}</div>
                <div className="text-xs font-mono text-muted-foreground">
                  /{tenant.slug} &bull; <span className="opacity-75">ID: {tenant.id}</span>
                </div>
              </div>
              <Badge variant="outline" className="text-[10px] font-semibold capitalize shrink-0">
                Paket {tenant.plan}
              </Badge>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-border/60">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Users className="h-3.5 w-3.5 text-primary shrink-0" />
                <span>{memberCount} Anggota</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Database className="h-3.5 w-3.5 text-primary shrink-0" />
                <span>{contentTypeCount} Skema</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <ImageIcon className="h-3.5 w-3.5 text-primary shrink-0" />
                <span>{mediaCount} Media</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Key className="h-3.5 w-3.5 text-primary shrink-0" />
                <span>{apiTokenCount} Token</span>
              </div>
            </div>
          </div>

          {activePaidSub && (
            <div className="rounded-lg border border-primary/30 bg-primary/10 p-3 space-y-2 text-xs">
              <div className="flex items-start gap-2 text-foreground">
                <CreditCard className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Workspace ini memiliki langganan berbayar aktif ({activePaidSub.plan})</p>
                  <p className="text-muted-foreground mt-0.5">
                    Langganan di DB akan diarsipkan, tetapi pastikan tagihan berulang (jika ada) di Midtrans juga telah dihentikan.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <Checkbox
                  id="force-delete-paid-sub"
                  checked={forceAck}
                  onCheckedChange={(v) => setForceAck(v === true)}
                />
                <Label htmlFor="force-delete-paid-sub" className="text-xs font-medium cursor-pointer">
                  Saya memahami risikonya dan tetap ingin menghapus workspace berbayar ini
                </Label>
              </div>
            </div>
          )}

          <div className="bg-destructive/10 p-3 rounded-lg text-destructive text-xs font-medium border border-destructive/20 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Menghapus workspace ini akan menghapus database dedicated (jika managed), seluruh konten, aset di storage, proyek Vercel, dan routing domain kustom secara permanen.
            </span>
          </div>

          <div className="space-y-2">
            <Label htmlFor="delete-confirm-input" className="text-xs font-semibold text-foreground">
              Ketik manual nama <span className="font-mono text-primary font-bold">{tenant.name}</span> atau slug{" "}
              <span className="font-mono text-primary font-bold">{tenant.slug}</span> untuk konfirmasi:
            </Label>
            <Input
              id="delete-confirm-input"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              placeholder={`Ketik "${tenant.name}" di sini`}
              className="font-mono text-xs"
              autoComplete="off"
              autoFocus
            />
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2 border-t border-border">
          <Button type="button" variant="outline" onClick={() => handleClose(false)} disabled={isSubmitting}>
            Batal
          </Button>
          <Button type="button" variant="destructive" onClick={() => onConfirm(forceAck)} disabled={!canSubmit}>
            {isSubmitting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-1.5 h-3.5 w-3.5" />}
            Ya, Hapus Permanen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
