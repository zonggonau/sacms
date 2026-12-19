"use client"

import { useState } from "react"
import { Download, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { useToast } from "@/hooks/use-toast"
import { ClientTypeSelect, Field } from "@/components/admin/proposals/proposal-fields"
import {
  buildLicenseContract,
  contractIsOutdated,
  findMissingForContract,
  toContractLicense,
  type ContractDetails,
  type LicenseContract,
} from "@/lib/license-contract"
import { downloadLicenseContractPdf } from "@/lib/license-contract-pdf"
import { formatLetterDate, getClientSegment, type CompanyProfile } from "@/lib/proposal-document"
import { errorMessage, requestJson, type License } from "./types"

export function LicenseContractForm({
  license,
  contract,
  company,
  onChanged,
}: {
  license: License
  contract: LicenseContract
  company: CompanyProfile
  onChanged: (contract: LicenseContract) => void
}) {
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()
  const [details, setDetails] = useState(contract.details)
  const [busy, setBusy] = useState(false)

  const issued = Boolean(contract.issuedAt)
  const locked = issued || busy
  const set = <K extends keyof ContractDetails>(key: K, value: ContractDetails[K]) =>
    setDetails((prev) => ({ ...prev, [key]: value }))

  const source = toContractLicense({ ...license, issuedAt: license.issuedAt ?? license.createdAt })
  const missing = issued ? [] : findMissingForContract(source, details, company)
  const segment = getClientSegment(details.clientType)
  const url = `/api/admin/license/${license.id}/contract`

  const run = async (failure: string, success: string, action: () => Promise<LicenseContract>) => {
    setBusy(true)
    try {
      const next = await action()
      onChanged(next)
      setDetails(next.details)
      toast({ title: success, description: next.issuedAt ? `Nomor ${next.number}` : undefined })
    } catch (error) {
      toast({ variant: "destructive", title: failure, description: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }
  const save = async (): Promise<LicenseContract> => (await requestJson(url, "PUT", details)).contract

  const handleIssue = async () => {
    const ok = await confirm({
      title: "Terbitkan perjanjian?",
      description:
        "Perjanjian mendapat nomor dan tanggal tetap. Isinya terkunci sesuai kuota dan nilai kontrak saat ini.",
      confirmLabel: "Terbitkan",
    })
    if (!ok) return
    await run("Perjanjian Belum Bisa Diterbitkan", "Perjanjian Diterbitkan", async () => {
      await save()
      return (await requestJson(url, "POST", { action: "issue" })).contract
    })
  }

  const handleRevise = async () => {
    const ok = await confirm({
      title: "Buat revisi perjanjian?",
      description:
        "Gunakan hanya bila perjanjian belum ditandatangani. Perjanjian yang sudah ditandatangani diubah dengan adendum.",
      confirmLabel: "Buat revisi",
    })
    if (!ok) return
    await run(
      "Gagal Membuat Revisi",
      "Perjanjian Dibuka Kembali",
      async () => (await requestJson(url, "POST", { action: "revise" })).contract,
    )
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      <p className="text-sm">
        {contract.number
          ? `Nomor ${contract.number}${contract.revision > 0 ? `, revisi ${contract.revision}` : ""}. ${
              contract.issuedAt ? `Diterbitkan ${formatLetterDate(contract.issuedAt)}.` : "Sedang direvisi."
            }`
          : "Perjanjian belum diterbitkan."}
      </p>
      {contractIsOutdated(contract, source) && (
        <p className="rounded-md border px-3 py-2 text-sm">
          Kuota atau nilai lisensi sudah berubah sejak perjanjian ini terbit. PDF tetap memuat data lama. Buat revisi, atau
          adendum bila sudah ditandatangani.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Jenis klien">
          <ClientTypeSelect value={details.clientType} onChange={(v) => set("clientType", v)} disabled={locked} />
        </Field>
        <Field label="NPWP pelanggan (opsional)">
          <Input value={details.npwp} onChange={(e) => set("npwp", e.target.value)} disabled={locked} />
        </Field>
        <Field label="Penanda tangan pelanggan">
          <Input value={details.signerName} onChange={(e) => set("signerName", e.target.value)} disabled={locked} />
        </Field>
        {segment !== "individual" && (
          <Field label="Jabatan penanda tangan">
            <Input value={details.signerTitle} onChange={(e) => set("signerTitle", e.target.value)} disabled={locked} />
          </Field>
        )}
        <Field label="Alamat pelanggan" className="sm:col-span-2">
          <Textarea rows={2} value={details.address} onChange={(e) => set("address", e.target.value)} disabled={locked} />
        </Field>
        <Field label="Pajak">
          <Select
            value={details.taxMode ?? ""}
            onValueChange={(v) => set("taxMode", v as ContractDetails["taxMode"])}
            disabled={locked}
          >
            <SelectTrigger className="w-full font-normal">
              <SelectValue placeholder="Pilih keterangan PPN" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="included">Sudah termasuk PPN</SelectItem>
              <SelectItem value="excluded">Belum termasuk PPN</SelectItem>
              <SelectItem value="none">Bukan PKP, tanpa PPN</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Pengadilan yang dipilih" hint="Contoh: Pengadilan Negeri Nabire. Sepakati dengan pelanggan.">
          <Input value={details.court} onChange={(e) => set("court", e.target.value)} disabled={locked} />
        </Field>
        <Field
          label="Cara pembayaran"
          hint={
            segment === "government"
              ? "Contoh: Dibayarkan setelah berita acara serah terima, sesuai mekanisme keuangan instansi."
              : "Contoh: Dibayar penuh paling lambat 14 hari kalender sejak perjanjian ditandatangani."
          }
          className="sm:col-span-2"
        >
          <Textarea
            rows={2}
            value={details.paymentTerms}
            onChange={(e) => set("paymentTerms", e.target.value)}
            disabled={locked}
          />
        </Field>
      </div>
      {missing.length > 0 && (
        <div className="rounded-md border px-3 py-2 text-sm">
          <p className="font-medium">Perlu dilengkapi sebelum perjanjian diterbitkan:</p>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
            {missing.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          onClick={() => downloadLicenseContractPdf(buildLicenseContract(source, { ...contract, details }, company))}
          disabled={busy}
        >
          <Download className="mr-1.5 h-4 w-4" />
          {issued ? "Unduh perjanjian (PDF)" : "Unduh konsep (PDF)"}
        </Button>
        {issued ? (
          <Button variant="outline" onClick={handleRevise} disabled={busy}>
            Buat revisi
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={() => run("Gagal Menyimpan", "Tersimpan", save)} disabled={busy}>
              Simpan
            </Button>
            <Button onClick={handleIssue} disabled={busy || missing.length > 0}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Terbitkan perjanjian
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
