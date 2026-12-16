import { Loader2, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Tenant } from "@/hooks/admin/use-admin-tenants"

interface TenantOverrideModalProps {
  isOpen: boolean
  onOpenChange?: (open: boolean) => void
  onClose?: () => void
  tenant: Tenant | null
  formData: {
    maxContentTypes: string
    maxContentEntries: string
    maxTeamMembers: string
    maxStorage: string
    maxApiCalls: string
    note: string
  }
  setFormData: (data: any) => void
  onSubmit: (e: React.FormEvent) => void
  isSubmitting?: boolean
  loading?: boolean
  onReset?: () => void
}

export function TenantOverrideModal({
  isOpen,
  onOpenChange,
  onClose,
  tenant,
  formData,
  setFormData,
  onSubmit,
  isSubmitting,
  loading,
  onReset,
}: TenantOverrideModalProps) {
  if (!tenant) return null

  const isBusy = isSubmitting || loading || false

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
          <DialogTitle>Kustomisasi Kuota Workspace</DialogTitle>
          <DialogDescription>
            Tetapkan batas kuota khusus untuk <span className="font-semibold text-foreground">{tenant.name}</span> (paket saat ini: <span className="capitalize font-medium">{tenant.plan}</span>).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4 py-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="maxContentTypes">Maks Model / Skema</Label>
              <Input
                id="maxContentTypes"
                type="number"
                min={0}
                step={1}
                placeholder="Default paket"
                value={formData.maxContentTypes}
                onChange={(e) => setFormData({ ...formData, maxContentTypes: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="maxContentEntries">Maks Entri Konten</Label>
              <Input
                id="maxContentEntries"
                type="number"
                min={0}
                step={1}
                placeholder="Default paket"
                value={formData.maxContentEntries}
                onChange={(e) => setFormData({ ...formData, maxContentEntries: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="maxTeamMembers">Anggota Tim</Label>
              <Input
                id="maxTeamMembers"
                type="number"
                min={0}
                step={1}
                placeholder="Default paket"
                value={formData.maxTeamMembers}
                onChange={(e) => setFormData({ ...formData, maxTeamMembers: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="maxStorage">Storage (MB)</Label>
              <Input
                id="maxStorage"
                type="number"
                min={0}
                step={1}
                placeholder="Default paket"
                value={formData.maxStorage}
                onChange={(e) => setFormData({ ...formData, maxStorage: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="maxApiCalls">API Calls / Bulan</Label>
              <Input
                id="maxApiCalls"
                type="number"
                min={0}
                step={1}
                placeholder="Default paket"
                value={formData.maxApiCalls}
                onChange={(e) => setFormData({ ...formData, maxApiCalls: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="override-note">Catatan Internal / Alasan</Label>
            <Textarea
              id="override-note"
              placeholder="Mengapa batas kuota workspace ini dikustomisasi?"
              value={formData.note}
              onChange={(e) => setFormData({ ...formData, note: e.target.value })}
              rows={2}
            />
          </div>

          <div className="bg-muted/50 p-3 rounded-lg flex items-start gap-2.5 border border-border">
            <AlertCircle className="h-4 w-4 text-primary shrink-0 mt-0.5" />
            <p className="text-xs text-muted-foreground leading-relaxed">
              Kolom yang dikosongkan akan mengikuti kuota default paket. Gunakan tombol <strong className="text-foreground">Reset ke Default</strong> untuk menghapus seluruh override.
            </p>
          </div>

          <DialogFooter className="pt-2 flex flex-col sm:flex-row gap-2 sm:justify-between items-center w-full">
            {onReset && (
              <Button
                type="button"
                variant="ghost"
                disabled={isBusy}
                onClick={onReset}
                className="text-destructive hover:text-destructive w-full sm:w-auto"
              >
                Reset ke Default
              </Button>
            )}
            <div className="flex items-center gap-2 w-full sm:w-auto ml-auto">
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() => handleClose(false)}
                className="w-full sm:w-auto"
              >
                Batal
              </Button>
              <Button type="submit" disabled={isBusy} className="w-full sm:w-auto">
                {isBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Simpan Override
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
