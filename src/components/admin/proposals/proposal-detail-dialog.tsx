"use client"

import { useEffect, useState } from "react"
import { useSession } from "next-auth/react"
import QRCode from "qrcode"
import { Download, FileCheck2, Loader2, Plus, Save, Trash2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { useToast } from "@/hooks/use-toast"
import {
  buildProposalLetter,
  EMPTY_OFFER,
  findMissingForIssue,
  formatLetterDate,
  getClientSegment,
  offerTotal,
  rupiah,
  TAX_MODES,
  type CompanyProfile,
  type OfferItem,
  type ProposalLetterSource,
  type ProposalOffer,
} from "@/lib/proposal-document"
import { LICENSE_PACKAGES, licensePackageOfferItem, type LicensePackageKey } from "@/lib/license-packages"
import { downloadProposalPdf } from "@/lib/proposal-pdf"
import { PROPOSAL_STAGES, getStageLabel, type ProposalStage } from "@/lib/proposal-stages"
import { ClientTypeSelect, Field } from "./proposal-fields"
import type { Proposal, ProposalActivity } from "./types"

export interface ProposalStaffOption {
  id: string
  name: string | null
  email: string
  role: string
}

interface ProposalDetailDialogProps {
  proposal: Proposal | null
  company: CompanyProfile
  staffMembers?: ProposalStaffOption[]
  onOpenChange: (open: boolean) => void
  onUpdated: (proposal: Proposal) => void
  onDeleted: (id: string) => void
  onStageChange: (id: string, stage: ProposalStage) => void
}

const ACTIVITY_TYPES = { note: "Catatan", call: "Telepon", email: "Email", meeting: "Pertemuan" } as const
const UNASSIGNED = "__unassigned__"
const NEW_ITEM: OfferItem = { name: "", description: "", quantity: 1, unit: "paket", unitPriceIdr: 0 }

type Form = {
  institutionName: string
  institutionType: string
  contactName: string
  contactEmail: string
  contactPhone: string
  estimatedValueIdr: string
  notes: string
  demoUrl: string
  featuresText: string
  offer: ProposalOffer
}

function toForm(proposal: Proposal): Form {
  return {
    institutionName: proposal.institutionName,
    institutionType: proposal.institutionType || "",
    contactName: proposal.contactName || "",
    contactEmail: proposal.contactEmail || "",
    contactPhone: proposal.contactPhone || "",
    estimatedValueIdr: proposal.estimatedValueIdr != null ? String(proposal.estimatedValueIdr) : "",
    notes: proposal.notes || "",
    demoUrl: proposal.demoUrl || "",
    featuresText: proposal.featuresText || "",
    offer: { ...EMPTY_OFFER, ...proposal.offer },
  }
}

export function ProposalDetailDialog({ proposal, onOpenChange, ...props }: ProposalDetailDialogProps) {
  return (
    <Dialog open={!!proposal} onOpenChange={onOpenChange}>
      {proposal && <ProposalDetail key={proposal.id} proposal={proposal} {...props} />}
    </Dialog>
  )
}

function ProposalDetail({
  proposal,
  company,
  staffMembers = [],
  onUpdated,
  onDeleted,
  onStageChange,
}: Omit<ProposalDetailDialogProps, "proposal" | "onOpenChange"> & { proposal: Proposal }) {
  const { data: session } = useSession()
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [form, setForm] = useState<Form>(() => toForm(proposal))
  const [busy, setBusy] = useState<"save" | "issue" | "pdf" | "ai" | "note" | null>(null)
  const [activities, setActivities] = useState<ProposalActivity[]>(proposal.activities || [])
  const [loadingActivities, setLoadingActivities] = useState(true)
  const [activityType, setActivityType] = useState<keyof typeof ACTIVITY_TYPES>("note")
  const [activityText, setActivityText] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/admin/proposals/${proposal.id}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => body?.proposal?.activities && setActivities(body.proposal.activities))
      .catch(() => {})
      .finally(() => !controller.signal.aborted && setLoadingActivities(false))
    return () => controller.abort()
    // A stage change adds its own line to the history.
  }, [proposal.id, proposal.stage])

  const issued = Boolean(proposal.issuedAt)
  const locked = issued || busy !== null
  const government = getClientSegment(form.institutionType) === "government"
  const total = offerTotal(form.offer.items)

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((prev) => ({ ...prev, [key]: value }))
  const setOffer = (patch: Partial<ProposalOffer>) =>
    setForm((prev) => ({ ...prev, offer: { ...prev.offer, ...patch } }))
  const setItem = (index: number, patch: Partial<OfferItem>) =>
    setOffer({ items: form.offer.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) })

  const fail = (title: string, description?: string) => toast({ variant: "destructive", title, description })

  const source: ProposalLetterSource = {
    institutionName: form.institutionName.trim(),
    institutionType: form.institutionType || null,
    contactName: form.contactName.trim() || null,
    featuresText: form.featuresText.trim() || null,
    demoUrl: form.demoUrl.trim() || null,
    offer: form.offer,
    letterNumber: proposal.letterNumber ?? null,
    issuedAt: proposal.issuedAt ?? null,
    revision: proposal.revision ?? 0,
  }
  const missing = issued ? [] : findMissingForIssue(source, company)

  const request = async (path: string, method: string, body: unknown) => {
    const res = await fetch(`/api/admin/proposals/${proposal.id}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || "Permintaan gagal diproses.")
    return data
  }

  const save = async () => {
    if (!form.institutionName.trim()) throw new Error("Nama klien wajib diisi.")
    if (form.offer.items.some((item) => !item.name.trim() || !item.unit.trim())) {
      throw new Error("Uraian dan satuan pada setiap rincian wajib diisi. Hapus baris yang tidak dipakai.")
    }
    const data = await request(
      "",
      "PATCH",
      issued
        ? { notes: form.notes.trim() || null }
        : {
            institutionName: form.institutionName.trim(),
            institutionType: form.institutionType || null,
            contactName: form.contactName.trim() || null,
            contactEmail: form.contactEmail.trim() || null,
            contactPhone: form.contactPhone.trim() || null,
            estimatedValueIdr: form.estimatedValueIdr.trim() ? Number(form.estimatedValueIdr) : null,
            notes: form.notes.trim() || null,
            demoUrl: form.demoUrl.trim() || null,
            featuresText: form.featuresText.trim() || null,
            offer: form.offer,
          },
    )
    onUpdated(data.proposal)
    set("estimatedValueIdr", data.proposal.estimatedValueIdr != null ? String(data.proposal.estimatedValueIdr) : "")
  }

  const run = async (kind: NonNullable<typeof busy>, failure: string, action: () => Promise<void>) => {
    setBusy(kind)
    try {
      await action()
    } catch (error) {
      fail(failure, error instanceof Error ? error.message : undefined)
    } finally {
      setBusy(null)
    }
  }

  const handleSave = () =>
    run("save", "Gagal Menyimpan", async () => {
      await save()
      toast({ title: "Tersimpan" })
    })

  const handleIssue = async () => {
    const ok = await confirm({
      title: "Terbitkan surat penawaran?",
      description:
        "Surat mendapat nomor dan tanggal tetap, lalu isinya terkunci. Perubahan setelah ini dilakukan melalui revisi.",
      confirmLabel: "Terbitkan",
    })
    if (!ok) return
    await run("issue", "Surat Belum Bisa Diterbitkan", async () => {
      await save()
      const data = await request("/letter", "POST", { action: "issue" })
      onUpdated(data.proposal)
      setForm(toForm(data.proposal))
      setActivities(data.proposal.activities || [])
      toast({ title: "Surat Diterbitkan", description: `Nomor ${data.proposal.letterNumber}` })
    })
  }

  const handleRevise = async () => {
    const ok = await confirm({
      title: "Buat revisi surat?",
      description: "Isi surat dibuka kembali. Nomor surat tetap, dengan keterangan revisi dan tanggal baru saat diterbitkan lagi.",
      confirmLabel: "Buat revisi",
    })
    if (!ok) return
    await run("issue", "Gagal Membuat Revisi", async () => {
      const data = await request("/letter", "POST", { action: "revise" })
      onUpdated(data.proposal)
      setActivities(data.proposal.activities || [])
    })
  }

  const handleDownload = () =>
    run("pdf", "Gagal Membuat PDF", async () => {
      const qr = source.demoUrl ? await QRCode.toDataURL(source.demoUrl, { margin: 1, width: 240 }) : undefined
      downloadProposalPdf(buildProposalLetter(source, company), qr)
    })

  const handleSuggestPages = () =>
    run("ai", "Gagal Membuat Saran", async () => {
      const res = await fetch("/api/admin/proposals/suggest-features", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          institutionName: form.institutionName,
          institutionType: form.institutionType || undefined,
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok || !Array.isArray(body.features)) throw new Error(body.error)
      set("featuresText", body.features.join(", "))
      toast({ title: "Saran Halaman Dibuat", description: "Periksa kembali sebelum menyimpan." })
    })

  const handleAssign = (assignedToId: string | null) =>
    run("save", "Gagal Mengubah Penanggung Jawab", async () => {
      onUpdated((await request("", "PATCH", { assignedToId })).proposal)
    })

  const handleAddActivity = () =>
    run("note", "Gagal Menambah Aktivitas", async () => {
      const data = await request("/activities", "POST", { type: activityType, message: activityText.trim() })
      setActivities((prev) => [data.activity, ...prev])
      setActivityText("")
    })

  const handleDelete = async () => {
    const ok = await confirm({
      title: `Hapus penawaran "${proposal.institutionName}"?`,
      confirmLabel: "Hapus",
      variant: "destructive",
    })
    if (!ok) return
    await run("save", "Gagal Menghapus", async () => {
      await request("", "DELETE", {})
      toast({ title: "Penawaran Dihapus" })
      onDeleted(proposal.id)
    })
  }

  const canDelete =
    !proposal.letterNumber &&
    (session?.user?.role === "super_admin" ||
      (proposal.createdBy?.id === session?.user?.id && proposal.stage === "draft"))

  return (
    <>
      {confirmDialog}
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{proposal.institutionName}</DialogTitle>
          <DialogDescription>
            {proposal.letterNumber
              ? `Nomor ${proposal.letterNumber}${proposal.revision > 0 ? `, revisi ${proposal.revision}` : ""}. ${
                  proposal.issuedAt ? `Diterbitkan ${formatLetterDate(proposal.issuedAt)}.` : "Sedang direvisi."
                }`
              : "Surat belum diterbitkan."}
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="client">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="client">Klien</TabsTrigger>
            <TabsTrigger value="offer">Isi surat</TabsTrigger>
            <TabsTrigger value="follow-up">Tindak lanjut</TabsTrigger>
          </TabsList>

          <TabsContent value="client" className="grid gap-4 pt-3 sm:grid-cols-2">
            <Field label={getClientSegment(form.institutionType) === "individual" ? "Nama klien" : "Nama instansi atau usaha"}>
              <Input value={form.institutionName} onChange={(e) => set("institutionName", e.target.value)} disabled={locked} />
            </Field>
            <Field label="Jenis klien" hint="Menentukan cara penyapaan dan ketentuan di dalam surat.">
              <ClientTypeSelect value={form.institutionType} onChange={(v) => set("institutionType", v)} disabled={locked} />
            </Field>
            <Field
              label={government ? "Jabatan pejabat yang dituju" : "Jabatan penerima (opsional)"}
              hint={government ? "Contoh: Kepala Dinas Komunikasi dan Informatika Kabupaten Nabire" : undefined}
            >
              <Input
                value={form.offer.recipientPosition}
                onChange={(e) => setOffer({ recipientPosition: e.target.value })}
                disabled={locked}
              />
            </Field>
            <Field label={government ? "Nama narahubung (u.p.)" : "Nama penerima"}>
              <Input value={form.contactName} onChange={(e) => set("contactName", e.target.value)} disabled={locked} />
            </Field>
            <Field label="Email">
              <Input type="email" value={form.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} disabled={locked} />
            </Field>
            <Field label="Telepon">
              <Input value={form.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} disabled={locked} />
            </Field>
            <Field label="Alamat penerima" className="sm:col-span-2">
              <Textarea
                rows={2}
                value={form.offer.recipientAddress}
                onChange={(e) => setOffer({ recipientAddress: e.target.value })}
                disabled={locked}
              />
            </Field>
            <Field label="Catatan internal" hint="Hanya untuk tim, tidak dicetak di surat." className="sm:col-span-2">
              <Textarea rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} disabled={busy !== null} />
            </Field>
          </TabsContent>

          <TabsContent value="offer" className="space-y-5 pt-3">
            {issued && (
              <p className="rounded-md border px-3 py-2 text-sm">
                Surat sudah diterbitkan, jadi isinya terkunci. Pilih Buat Revisi untuk mengubahnya.
              </p>
            )}
            <Field label="Perihal">
              <Input
                value={form.offer.subject}
                onChange={(e) => setOffer({ subject: e.target.value })}
                placeholder="Penawaran Pembuatan Website"
                disabled={locked}
              />
            </Field>
            <Field
              label="Dasar penawaran (opsional)"
              hint="Paragraf pembuka, misalnya merujuk pertemuan atau permintaan klien. Tulis hanya yang benar terjadi."
            >
              <Textarea
                rows={2}
                value={form.offer.background}
                onChange={(e) => setOffer({ background: e.target.value })}
                disabled={locked}
              />
            </Field>

            <div className="space-y-3">
              <h3 className="text-sm font-medium">Rincian pekerjaan dan harga</h3>
              {form.offer.items.map((item, index) => (
                <div key={index} className="grid grid-cols-2 gap-3 rounded-md border p-3 sm:grid-cols-12">
                  <Field label="Uraian" className="col-span-2 sm:col-span-5">
                    <Input value={item.name} onChange={(e) => setItem(index, { name: e.target.value })} disabled={locked} />
                  </Field>
                  <Field label="Volume" className="sm:col-span-2">
                    <Input
                      type="number"
                      min={1}
                      value={item.quantity || ""}
                      onChange={(e) => setItem(index, { quantity: Math.trunc(Number(e.target.value)) })}
                      disabled={locked}
                    />
                  </Field>
                  <Field label="Satuan" className="sm:col-span-2">
                    <Input value={item.unit} onChange={(e) => setItem(index, { unit: e.target.value })} disabled={locked} />
                  </Field>
                  <Field label="Harga satuan (Rp)" className="col-span-2 sm:col-span-3">
                    <Input
                      type="number"
                      min={0}
                      value={item.unitPriceIdr || ""}
                      onChange={(e) => setItem(index, { unitPriceIdr: Math.trunc(Number(e.target.value)) })}
                      disabled={locked}
                    />
                  </Field>
                  <Field label="Keterangan (opsional)" className="col-span-2 sm:col-span-9">
                    <Input
                      value={item.description}
                      onChange={(e) => setItem(index, { description: e.target.value })}
                      disabled={locked}
                    />
                  </Field>
                  <div className="col-span-2 flex items-end justify-between gap-2 sm:col-span-3">
                    <span className="pb-2 text-sm tabular-nums">{rupiah(item.quantity * item.unitPriceIdr)}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Hapus rincian ${index + 1}`}
                      onClick={() => setOffer({ items: form.offer.items.filter((_, i) => i !== index) })}
                      disabled={locked}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setOffer({
                      items: [
                        ...form.offer.items,
                        // The earlier estimate becomes the price of the first line.
                        form.offer.items.length === 0
                          ? { ...NEW_ITEM, unitPriceIdr: Number(form.estimatedValueIdr) || 0 }
                          : NEW_ITEM,
                      ],
                    })
                  }
                  disabled={locked || form.offer.items.length >= 30}
                >
                  <Plus className="mr-1.5 h-4 w-4" /> Tambah rincian
                </Button>
                <Select
                  value=""
                  onValueChange={(key) =>
                    setOffer({ items: [...form.offer.items, licensePackageOfferItem(key as LicensePackageKey)] })
                  }
                  disabled={locked || form.offer.items.length >= 30}
                >
                  <SelectTrigger size="sm" aria-label="Tambah lisensi Enterprise">
                    <SelectValue placeholder="Tambah lisensi Enterprise" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(LICENSE_PACKAGES).map(([key, pkg]) => (
                      <SelectItem key={key} value={key}>
                        {pkg.label}, {rupiah(pkg.priceIdr)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                </div>
                {form.offer.items.length > 0 ? (
                  <span className="text-sm font-semibold tabular-nums">Total {rupiah(total)}</span>
                ) : (
                  <label className="flex items-center gap-2 text-sm">
                    Perkiraan nilai (Rp)
                    <Input
                      type="number"
                      min={0}
                      className="w-40"
                      value={form.estimatedValueIdr}
                      onChange={(e) => set("estimatedValueIdr", e.target.value)}
                      disabled={locked}
                    />
                  </label>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Pajak">
                <Select
                  value={form.offer.taxMode ?? ""}
                  onValueChange={(v) => setOffer({ taxMode: v as ProposalOffer["taxMode"] })}
                  disabled={locked}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Pilih keterangan PPN" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="included">Sudah termasuk PPN</SelectItem>
                    <SelectItem value="excluded">Belum termasuk PPN</SelectItem>
                    <SelectItem value="none">Bukan PKP, tanpa PPN</SelectItem>
                  </SelectContent>
                </Select>
                {form.offer.taxMode && (
                  <p className="text-xs text-muted-foreground">Dicetak: {TAX_MODES[form.offer.taxMode]}</p>
                )}
              </Field>
              <Field label="Masa berlaku (hari kalender)">
                <Input
                  type="number"
                  min={1}
                  max={365}
                  value={form.offer.validDays ?? ""}
                  onChange={(e) => setOffer({ validDays: e.target.value ? Math.trunc(Number(e.target.value)) : null })}
                  disabled={locked}
                />
              </Field>
              <Field label="Waktu pelaksanaan" hint="Contoh: 30 hari kerja sejak materi lengkap diterima.">
                <Textarea
                  rows={2}
                  value={form.offer.duration}
                  onChange={(e) => setOffer({ duration: e.target.value })}
                  disabled={locked}
                />
              </Field>
              <Field
                label="Cara pembayaran"
                hint={
                  government
                    ? "Contoh: Dibayarkan setelah berita acara serah terima, sesuai mekanisme keuangan instansi."
                    : "Contoh: 50% saat persetujuan, 50% setelah serah terima."
                }
              >
                <Textarea
                  rows={2}
                  value={form.offer.paymentTerms}
                  onChange={(e) => setOffer({ paymentTerms: e.target.value })}
                  disabled={locked}
                />
              </Field>
              <Field label="Pemeliharaan (opsional)" hint="Tulis hanya layanan yang benar disanggupi." className="sm:col-span-2">
                <Textarea
                  rows={2}
                  value={form.offer.support}
                  onChange={(e) => setOffer({ support: e.target.value })}
                  disabled={locked}
                />
              </Field>
            </div>

            <Field label="Halaman website (opsional)" hint="Pisahkan dengan koma. Saran AI hanya nama halaman dan perlu diperiksa.">
              <Textarea
                rows={2}
                value={form.featuresText}
                onChange={(e) => set("featuresText", e.target.value)}
                placeholder="Beranda, Profil, Layanan, Berita, Kontak"
                disabled={locked}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSuggestPages}
                disabled={locked || !form.institutionName.trim()}
              >
                {busy === "ai" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Sarankan halaman
              </Button>
            </Field>
            <Field label="Alamat contoh website (opsional)" hint="Dicetak sebagai tautan dan kode QR. Isi hanya bila contohnya sudah bisa dibuka.">
              <Input
                type="url"
                value={form.demoUrl}
                onChange={(e) => set("demoUrl", e.target.value)}
                placeholder="https://"
                disabled={locked}
              />
            </Field>

            {missing.length > 0 && (
              <div className="rounded-md border px-3 py-2 text-sm">
                <p className="font-medium">Perlu dilengkapi sebelum surat diterbitkan:</p>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {missing.map((label) => (
                    <li key={label}>{label}</li>
                  ))}
                </ul>
              </div>
            )}
          </TabsContent>

          <TabsContent value="follow-up" className="space-y-5 pt-3">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tahap">
                <Select value={proposal.stage} onValueChange={(v) => onStageChange(proposal.id, v as ProposalStage)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROPOSAL_STAGES.map((stage) => (
                      <SelectItem key={stage.key} value={stage.key}>
                        {stage.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Penanggung jawab">
                <Select
                  value={proposal.assignedToId || UNASSIGNED}
                  onValueChange={(v) => handleAssign(v === UNASSIGNED ? null : v)}
                  disabled={busy !== null}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNASSIGNED}>Belum ditentukan</SelectItem>
                    {staffMembers.map((staff) => (
                      <SelectItem key={staff.id} value={staff.id}>
                        {staff.name || staff.email}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {proposal.stage === "lost" && proposal.lostReason && (
              <p className="text-sm">Alasan tidak berlanjut: {proposal.lostReason}</p>
            )}

            <div className="space-y-3">
              <h3 className="text-sm font-medium">Riwayat</h3>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select value={activityType} onValueChange={(v) => setActivityType(v as keyof typeof ACTIVITY_TYPES)}>
                  <SelectTrigger className="sm:w-36" aria-label="Jenis aktivitas">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(ACTIVITY_TYPES).map(([key, label]) => (
                      <SelectItem key={key} value={key}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={activityText}
                  onChange={(e) => setActivityText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && activityText.trim() && busy === null && handleAddActivity()}
                  placeholder="Hasil tindak lanjut"
                  aria-label="Hasil tindak lanjut"
                />
                <Button variant="outline" onClick={handleAddActivity} disabled={busy !== null || !activityText.trim()}>
                  Tambah
                </Button>
              </div>
              {loadingActivities ? (
                <p className="text-sm text-muted-foreground">Memuat riwayat...</p>
              ) : activities.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada aktivitas.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {activities.map((activity) => (
                    <li key={activity.id} className="py-2">
                      <div className="flex flex-wrap justify-between gap-x-3">
                        <span className="font-medium">
                          {activity.type === "status_change"
                            ? `Tahap: ${getStageLabel(activity.fromStage || "")} ke ${getStageLabel(activity.toStage || "")}`
                            : ACTIVITY_TYPES[activity.type as keyof typeof ACTIVITY_TYPES] || activity.type}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {activity.author?.name || activity.author?.email || "Sistem"},{" "}
                          {new Date(activity.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                        </span>
                      </div>
                      {activity.message && <p className="text-muted-foreground">{activity.message}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter className="flex-wrap gap-2">
          {canDelete && (
            <Button variant="ghost" onClick={handleDelete} disabled={busy !== null} className="text-destructive sm:mr-auto">
              Hapus
            </Button>
          )}
          <Button variant="outline" onClick={handleDownload} disabled={busy !== null}>
            {busy === "pdf" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            {issued ? "Unduh surat (PDF)" : "Unduh konsep (PDF)"}
          </Button>
          <Button variant="outline" onClick={handleSave} disabled={busy !== null}>
            {busy === "save" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
            Simpan
          </Button>
          {issued ? (
            <Button variant="outline" onClick={handleRevise} disabled={busy !== null}>
              Buat revisi
            </Button>
          ) : (
            <Button onClick={handleIssue} disabled={busy !== null || missing.length > 0}>
              {busy === "issue" ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <FileCheck2 className="mr-1.5 h-4 w-4" />
              )}
              Terbitkan surat
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </>
  )
}
