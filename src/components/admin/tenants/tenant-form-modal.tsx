import { useEffect, useState } from "react"
import { Eye, EyeOff, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { SYSTEM_TENANT_SLUG } from "@/lib/constants"
import { DEFAULT_LIMITS } from "@/lib/constants/tenant-limits"
import React from "react"

const TENANT_PLANS = Object.keys(DEFAULT_LIMITS)
const EDITABLE_STATUSES = ["active", "suspended"] as const
const MASK = "••••••••"

interface TenantFormModalProps {
  isOpen: boolean
  onOpenChange?: (open: boolean) => void
  onClose?: () => void
  isEditing?: boolean
  mode?: "create" | "edit"
  tenantId?: string
  formData: {
    name: string
    slug: string
    description: string
    plan: string
    status: string
    databaseUrl: string
  }
  setFormData: (data: any) => void
  onSubmit: (e: React.FormEvent) => void
  isSubmitting: boolean
}

export function TenantFormModal({
  isOpen,
  onOpenChange,
  onClose,
  isEditing,
  mode,
  tenantId,
  formData,
  setFormData,
  onSubmit,
  isSubmitting,
}: TenantFormModalProps) {
  const isEditMode = isEditing ?? mode === "edit"
  const isSystemTenant =
    isEditMode &&
    (formData.slug === SYSTEM_TENANT_SLUG ||
      formData.slug === "sacms" ||
      formData.name.toLowerCase() === "sacms global")

  const [revealing, setRevealing] = useState(false)
  const [revealed, setRevealed] = useState(false)

  // Always reset revealed state when dialog closes or switches target tenant
  useEffect(() => {
    setRevealed(false)
    setRevealing(false)
  }, [isOpen, tenantId])

  const handleRevealDatabaseUrl = async () => {
    if (revealed) {
      setFormData({ ...formData, databaseUrl: MASK })
      setRevealed(false)
      return
    }
    if (!tenantId) return
    setRevealing(true)
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}?reveal=databaseUrl`)
      if (res.ok) {
        const data = await res.json()
        setFormData({ ...formData, databaseUrl: data.value || "" })
        setRevealed(true)
      }
    } finally {
      setRevealing(false)
    }
  }

  const handleClose = (open: boolean) => {
    if (!open) {
      if (onClose) onClose()
      if (onOpenChange) onOpenChange(false)
    } else {
      if (onOpenChange) onOpenChange(true)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditMode ? "Ubah Rincian Workspace" : "Buat Workspace Baru"}</DialogTitle>
          <DialogDescription>
            {isEditMode
              ? "Perbarui konfigurasi, paket, status, atau koneksi database dedicated workspace."
              : "Buat lingkungan workspace terisolasi baru dengan owner akun Anda."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="tenant-name">Nama Workspace</Label>
            <Input
              id="tenant-name"
              placeholder="PT Nusantara Digital"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              required
              disabled={isSystemTenant}
            />
          </div>

          {isEditMode && (
            <div className="space-y-2">
              <Label htmlFor="tenant-slug">Slug (Identitas URL)</Label>
              <Input id="tenant-slug" value={formData.slug} disabled className="font-mono text-xs" />
              <p className="text-xs text-muted-foreground">Slug workspace bersifat tetap setelah dibuat.</p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="tenant-description">Deskripsi (Opsional)</Label>
            <Textarea
              id="tenant-description"
              placeholder="Catatan singkat tentang workspace ini..."
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="tenant-plan">Paket Langganan</Label>
              <Select
                value={formData.plan}
                onValueChange={(val) => setFormData({ ...formData, plan: val })}
                disabled={isSystemTenant}
              >
                <SelectTrigger id="tenant-plan">
                  <SelectValue placeholder="Pilih paket" />
                </SelectTrigger>
                <SelectContent>
                  {TENANT_PLANS.map((plan) => (
                    <SelectItem key={plan} value={plan} className="capitalize">
                      {plan}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="tenant-status">Status</Label>
              <Select
                value={EDITABLE_STATUSES.includes(formData.status as any) ? formData.status : "active"}
                onValueChange={(val) => setFormData({ ...formData, status: val })}
                disabled={isSystemTenant}
              >
                <SelectTrigger id="tenant-status">
                  <SelectValue placeholder="Pilih status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Aktif</SelectItem>
                  <SelectItem value="suspended">Ditangguhkan (Suspended)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="tenant-database-url" className="flex items-center gap-2">
                Database URL
                <Badge variant="orange" className="text-[10px] uppercase tracking-wider">
                  BYODB / Enterprise
                </Badge>
              </Label>
              {isEditMode && tenantId && formData.databaseUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleRevealDatabaseUrl}
                  disabled={revealing}
                  className="h-6 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                >
                  {revealing ? (
                    <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                  ) : revealed ? (
                    <EyeOff className="h-3 w-3 mr-1" />
                  ) : (
                    <Eye className="h-3 w-3 mr-1" />
                  )}
                  {revealed ? "Sembunyikan" : "Tampilkan"}
                </Button>
              )}
            </div>
            <Input
              id="tenant-database-url"
              placeholder="postgresql://user:pass@host:5432/db"
              value={formData.databaseUrl}
              onChange={(e) => setFormData({ ...formData, databaseUrl: e.target.value })}
              disabled={isSystemTenant}
              type={isEditMode && formData.databaseUrl === MASK ? "password" : "text"}
            />
            <p className="text-xs text-muted-foreground">
              {isEditMode && formData.databaseUrl === MASK
                ? 'Tersimpan terenkripsi — klik "Tampilkan" untuk melihat/mengubahnya, atau kosongkan untuk kembali ke shared pool.'
                : "Opsional. Kosongkan untuk memakai database shared pool. Disimpan terenkripsi AES-256-GCM."}
            </p>
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => handleClose(false)} disabled={isSubmitting}>
              Batal
            </Button>
            <Button type="submit" disabled={isSubmitting || isSystemTenant}>
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEditMode ? "Simpan Perubahan" : "Buat Workspace"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
