"use client"

import { useId } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { MousePointer2, Link2, ExternalLink } from "lucide-react"
import { cn } from "@/lib/utils"
import { isSafeHref } from "@/lib/safe-href"

interface ButtonValue {
  text: string
  url: string
  target?: "_blank" | "_self"
}

interface ButtonFieldProps {
  value: ButtonValue | null | string
  onChange: (value: ButtonValue) => void
  label?: React.ReactNode
  required?: boolean
  disabled?: boolean
  error?: string
}

export function ButtonField({
  value,
  onChange,
  label,
  required,
  disabled = false,
  error,
}: ButtonFieldProps) {
  const checkboxId = useId()
  const textInputId = useId()
  const urlInputId = useId()
  // Handle if value comes as string (shouldn't happen with new system but for safety)
  let initialValue: ButtonValue = { text: "", url: "", target: "_self" }
  if (value) {
    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value)
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          initialValue = { ...initialValue, ...parsed }
        } else {
          initialValue = { text: value, url: "", target: "_self" }
        }
      } catch {
        initialValue = { text: value, url: "", target: "_self" }
      }
    } else if (typeof value === "object") {
      initialValue = { ...initialValue, ...value }
    }
  }

  const unsafeUrl = Boolean(initialValue.url?.trim() && !isSafeHref(initialValue.url, { allowMailtoTel: true }))

  const handleChange = (updates: Partial<ButtonValue>) => {
    onChange({ ...initialValue, ...updates })
  }

  return (
    <div className="space-y-3">
      {label && (
        <div className="flex items-center justify-between">
          {typeof label === "string" ? (
            <Label className={cn("text-sm font-bold", error && "text-destructive")}>
              {label}
              {required && <span className="text-destructive ml-1">*</span>}
            </Label>
          ) : (
            label
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-muted/20 border border-dashed border-border/80">
        <div className="space-y-1.5">
          <Label htmlFor={textInputId} className="text-xs font-semibold text-muted-foreground pl-1">
            Label Tombol
          </Label>
          <div className="relative">
            <MousePointer2 className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground opacity-50" />
            <Input
              id={textInputId}
              disabled={disabled}
              value={initialValue.text || ""}
              onChange={(e) => handleChange({ text: e.target.value })}
              placeholder="Contoh: Pelajari Selengkapnya"
              className="pl-9 h-9 bg-background border border-border/70 rounded-xl text-xs"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={urlInputId} className="text-xs font-semibold text-muted-foreground pl-1">
            URL Tautan
          </Label>
          <div className="relative">
            <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground opacity-50" />
            <Input
              id={urlInputId}
              disabled={disabled}
              value={initialValue.url || ""}
              onChange={(e) => handleChange({ url: e.target.value })}
              placeholder="https://..."
              className="pl-9 h-9 bg-background border border-border/70 rounded-xl text-xs"
            />
          </div>
        </div>

        <div className="sm:col-span-2 flex items-center justify-end gap-4 mt-1">
          <div className="flex items-center space-x-2">
            <Checkbox
              id={checkboxId}
              disabled={disabled}
              className="cursor-pointer"
              checked={initialValue.target === "_blank"}
              onCheckedChange={(checked) => handleChange({ target: checked ? "_blank" : "_self" })}
            />
            <Label htmlFor={checkboxId} className="text-xs text-muted-foreground cursor-pointer flex items-center gap-1">
              Buka di tab baru <ExternalLink className="h-3 w-3" />
            </Label>
          </div>
        </div>
      </div>

      {unsafeUrl && (
        <p className="text-xs text-amber-600 dark:text-amber-400 pl-1 font-medium">
          URL harus diawali dengan https://, http://, /, #, mailto:, atau tel:.
        </p>
      )}
      {error && <p className="text-xs text-destructive pl-1 font-medium">{error}</p>}
    </div>
  )
}
