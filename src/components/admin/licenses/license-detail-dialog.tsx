"use client"

import { useEffect, useState, type ReactNode } from "react"
import { Loader2 } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { useToast } from "@/hooks/use-toast"
import { copyToClipboard } from "@/lib/clipboard"
import { Field } from "@/components/admin/proposals/proposal-fields"
import type { LicenseContract } from "@/lib/license-contract"
import { LICENSE_TYPE_LABELS } from "@/lib/license-packages"
import { formatLetterDate, rupiah, type CompanyProfile } from "@/lib/proposal-document"
import { LicenseContractForm } from "./license-contract-form"
import { errorMessage, licenseStatusLabel, requestJson, type License, type LicenseActivation } from "./types"

const QUOTA_FIELDS = [
  { key: "maxWorkspaces", label: "Jumlah workspace", hint: "999999 berarti tanpa batas. Kosong: mengikuti paket akun." },
  { key: "storageGb", label: "Penyimpanan (GB)", hint: "Kosong: mengikuti paket akun." },
  { key: "aiCredits", label: "Kredit AI", hint: "Kosong: mengikuti paket akun." },
  { key: "maxInstances", label: "Jumlah akun", hint: "Akun yang boleh memakai kunci ini." },
  { key: "priceIdr", label: "Nilai kontrak (Rp)", hint: "Kosongkan bila tanpa biaya." },
] as const

type Detail = { license: License; activations: LicenseActivation[]; contract: LicenseContract }

export function LicenseDetailDialog({
  licenseId,
  company,
  onClose,
  onChanged,
}: {
  licenseId: string
  company: CompanyProfile
  onClose: () => void
  onChanged: () => void
}) {
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()
  const [detail, setDetail] = useState<Detail | null>(null)
  const [quota, setQuota] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const [failed, setFailed] = useState<string | null>(null)
  const url = `/api/admin/license/${licenseId}`

  useEffect(() => {
    let active = true
    requestJson(`${url}?include=detail`)
      .then((data: Detail) => {
        if (!active) return
        setDetail(data)
        setQuota(Object.fromEntries(QUOTA_FIELDS.map(({ key }) => [key, data.license[key]?.toString() ?? ""])))
      })
      .catch((error) => active && setFailed(errorMessage(error) ?? "Gagal memuat lisensi."))
    return () => {
      active = false
    }
  }, [url, version])

  const run = async (failure: string, success: string, action: () => Promise<unknown>, close = false) => {
    setBusy(true)
    try {
      await action()
      toast({ title: success })
      onChanged()
      if (close) onClose()
      else setVersion((value) => value + 1)
    } catch (error) {
      toast({ variant: "destructive", title: failure, description: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const copyKey = async () => {
    try {
      const { licenseKey } = await requestJson(url)
      await Promise.resolve(copyToClipboard(licenseKey))
      toast({ title: "Kunci Tersalin", description: "Pembukaan kunci ini dicatat di log audit." })
    } catch (error) {
      toast({ variant: "destructive", title: "Gagal Menyalin", description: errorMessage(error) })
    }
  }

  const saveQuota = () =>
    run("Gagal Menyimpan", "Kuota Tersimpan", () => {
      const entries = QUOTA_FIELDS.map(({ key }) => [key, quota[key].trim() ? Number(quota[key]) : null])
      const body = Object.fromEntries(entries)
      return requestJson(url, "PATCH", { ...body, maxInstances: body.maxInstances ?? 1 })
    })

  const toggleRevoke = async (license: License) => {
    const revoke = license.status !== "revoked"
    if (revoke) {
      const ok = await confirm({
        title: `Cabut lisensi ${license.customerName}?`,
        description:
          "Lisensi langsung berhenti berlaku walau sedang dipakai. Beri tahu pelanggan secara tertulis lebih dulu. Lisensi dapat diaktifkan kembali.",
        confirmLabel: "Cabut lisensi",
        variant: "destructive",
      })
      if (!ok) return
    }
    await run("Gagal Mengubah Status", revoke ? "Lisensi Dicabut" : "Lisensi Aktif Kembali", () =>
      requestJson(url, "PATCH", { status: revoke ? "revoked" : "active" }),
    )
  }

  const remove = async (license: License) => {
    const ok = await confirm({
      title: `Hapus lisensi ${license.customerName}?`,
      description: "Lisensi dihapus permanen dan kuncinya tidak dapat dipakai lagi.",
      confirmLabel: "Hapus",
      variant: "destructive",
    })
    if (ok) await run("Lisensi Tidak Dapat Dihapus", "Lisensi Dihapus", () => requestJson(url, "DELETE"), true)
  }

  const release = async (activation: LicenseActivation) => {
    const ok = await confirm({
      title: `Lepas akun ${activation.userEmail || activation.userId}?`,
      description: "Akun ini tidak lagi memakai lisensi, dan tempatnya dapat dipakai akun lain.",
      confirmLabel: "Lepas akun",
      variant: "destructive",
    })
    if (!ok) return
    await run("Gagal Melepas Akun", "Akun Dilepas", () =>
      requestJson(`${url}/activations/${activation.id}`, "DELETE"),
    )
  }

  const license = detail?.license
  const quotaChanged = license && QUOTA_FIELDS.some(({ key }) => quota[key] !== (license[key]?.toString() ?? ""))

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {confirmDialog}
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            {license ? license.organization || license.customerName : "Lisensi"}
          </DialogTitle>
          <DialogDescription>
            {license
              ? `${LICENSE_TYPE_LABELS[license.type] || license.type}, ${licenseStatusLabel(license).toLowerCase()}, sampai ${formatLetterDate(license.expiresAt)}`
              : failed || "Memuat data lisensi..."}
          </DialogDescription>
        </DialogHeader>

        {!detail || !license ? (
          !failed && <Loader2 className="mx-auto my-12 h-5 w-5 animate-spin" aria-label="Memuat" />
        ) : (
          <Tabs defaultValue="summary">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="summary">Ringkasan</TabsTrigger>
              <TabsTrigger value="quota">Kuota</TabsTrigger>
              <TabsTrigger value="contract">Perjanjian</TabsTrigger>
            </TabsList>

            <TabsContent value="summary" className="space-y-5 pt-3">
              <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
                <Row label="Narahubung">{license.customerName}</Row>
                <Row label="Email">{license.customerEmail || "Belum diisi"}</Row>
                <Row label="Nilai kontrak">{license.priceIdr ? rupiah(license.priceIdr) : "Tanpa biaya"}</Row>
                <Row label="Kunci lisensi">{license.displayKey}</Row>
                <Row label="Diterbitkan">
                  {formatLetterDate(license.createdAt)}
                  {license.createdBy ? ` oleh ${license.createdBy}` : ""}
                </Row>
                <Row label="Terakhir diperiksa sistem">
                  {license.lastValidatedAt ? formatLetterDate(license.lastValidatedAt) : "Belum pernah"}
                </Row>
              </dl>

              <div className="space-y-2">
                <h3 className="text-sm font-medium">
                  Akun yang memakai lisensi ({detail.activations.length} dari {license.maxInstances})
                </h3>
                {detail.activations.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Belum ada akun yang mengaktifkan kunci ini.</p>
                ) : (
                  <ul className="divide-y rounded-md border text-sm">
                    {detail.activations.map((activation) => (
                      <li key={activation.id} className="flex items-center justify-between gap-3 px-3 py-2">
                        <span className="min-w-0">
                          <span className="block truncate">{activation.userEmail || activation.userId}</span>
                          <span className="text-xs text-muted-foreground">
                            Sejak {formatLetterDate(activation.activatedAt)}
                          </span>
                        </span>
                        <Button variant="outline" size="sm" onClick={() => release(activation)} disabled={busy}>
                          Lepas
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex flex-wrap gap-2 border-t pt-4">
                <Button variant="outline" onClick={copyKey} disabled={busy}>
                  Salin kunci
                </Button>
                <Button variant="outline" onClick={() => toggleRevoke(license)} disabled={busy}>
                  {license.status === "revoked" ? "Aktifkan kembali" : "Cabut lisensi"}
                </Button>
                {!license.contractNumber && license.activationCount === 0 && (
                  <Button variant="ghost" className="text-destructive" onClick={() => remove(license)} disabled={busy}>
                    Hapus
                  </Button>
                )}
              </div>
            </TabsContent>

            <TabsContent value="quota" className="space-y-4 pt-3">
              <div className="grid gap-4 sm:grid-cols-2">
                {QUOTA_FIELDS.map(({ key, label, hint }) => (
                  <Field key={key} label={label} hint={hint}>
                    <Input
                      type="number"
                      min={0}
                      value={quota[key] ?? ""}
                      onChange={(e) => setQuota((prev) => ({ ...prev, [key]: e.target.value }))}
                      disabled={busy}
                    />
                  </Field>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">Berlaku langsung, tanpa kunci baru.</p>
                <Button onClick={saveQuota} disabled={busy || !quotaChanged}>
                  Simpan kuota
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="contract" className="pt-3">
              <LicenseContractForm
                license={license}
                contract={detail.contract}
                company={company}
                onChanged={(contract) => {
                  setDetail({ ...detail, contract, license: { ...license, contractNumber: contract.number } })
                  onChanged()
                }}
              />
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  )
}
