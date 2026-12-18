"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import type { MemberField } from "@/lib/member-fields"

const INPUT_TYPES: Partial<Record<MemberField["type"], string>> = { number: "number", date: "date", email: "email", phone: "tel", url: "url" }
const EMPTY = "__empty__"

/** Typed inputs for the workspace's member fields. `values` is null while the JSON below does not parse. */
export function MemberFieldInputs({
  fields,
  values,
  onChange,
}: {
  fields: MemberField[]
  values: Record<string, unknown> | null
  onChange: (next: Record<string, unknown>) => void
}) {
  const set = (slug: string, value: unknown) => {
    const next = { ...values }
    if (value === undefined) delete next[slug]
    else next[slug] = value
    onChange(next)
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map((field) => {
        const id = `member-field-${field.slug}`
        const value = values?.[field.slug]
        const text = value === null || value === undefined ? "" : String(value)
        const options = field.type === "boolean" ? ["true", "false"] : field.type === "select" ? (field.options ?? []) : null
        return (
          <div key={field.slug} className={`space-y-1.5 ${field.type === "textarea" ? "sm:col-span-2" : ""}`}>
            <Label htmlFor={id} className="text-xs font-semibold">
              {field.name}
              {field.editableBy === "admin" && <span className="ml-1 font-normal text-muted-foreground">(hanya admin)</span>}
            </Label>
            {options ? (
              <Select
                value={text || EMPTY}
                disabled={!values}
                onValueChange={(v) => set(field.slug, v === EMPTY ? undefined : field.type === "boolean" ? v === "true" : v)}
              >
                <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={EMPTY}>Belum diisi</SelectItem>
                  {options.map((option) => (
                    <SelectItem key={option} value={option}>
                      {field.type === "boolean" ? (option === "true" ? "Ya" : "Tidak") : option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : field.type === "textarea" ? (
              <Textarea id={id} rows={3} value={text} disabled={!values} onChange={(e) => set(field.slug, e.target.value || undefined)} />
            ) : (
              <Input
                id={id}
                type={INPUT_TYPES[field.type] ?? "text"}
                step={field.type === "number" ? "any" : undefined}
                value={text}
                disabled={!values}
                onChange={(e) => set(field.slug, e.target.value === "" ? undefined : field.type === "number" ? Number(e.target.value) : e.target.value)}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
