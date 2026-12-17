"use client"

import { useEffect, useId, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import { MapPin, Code, Loader2, AlertCircle, Wand2, X } from "lucide-react"
import dynamic from "next/dynamic"
import { cn } from "@/lib/utils"

const MapPicker = dynamic(() => import("./map-picker"), {
  ssr: false,
  loading: () => (
    <div className="h-[300px] w-full bg-muted flex items-center justify-center rounded-xl border border-border">
      <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
    </div>
  ),
})

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

function formatJsonValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return ""
  if (typeof value === "string") return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return ""
  }
}

interface AdvancedFieldProps {
  value: unknown
  onChange: (value: unknown) => void
  required?: boolean
  disabled?: boolean
  error?: string
  placeholder?: string
  label?: string
  type?: "json" | "color" | "location"
}

export function AdvancedField({
  value,
  onChange,
  required,
  disabled = false,
  error,
  placeholder,
  label,
  type = "json",
}: AdvancedFieldProps) {
  const fieldId = useId()
  const [jsonText, setJsonText] = useState<string>(() => (type === "json" ? formatJsonValue(value) : ""))
  const [jsonError, setJsonError] = useState<string | null>(null)
  const [isEditingJson, setIsEditingJson] = useState(false)

  // Keep local JSON buffer in sync when parent value changes externally (e.g. AI Smart Fill, Reset, Locale switch)
  useEffect(() => {
    if (type !== "json" || isEditingJson) return
    setJsonText(formatJsonValue(value))
    setJsonError(null)
  }, [type, value, isEditingJson])

  const handleJsonChange = (raw: string) => {
    setJsonText(raw)
    if (raw.trim() === "") {
      setJsonError(null)
      onChange("")
      return
    }
    try {
      const parsed = JSON.parse(raw)
      setJsonError(null)
      onChange(parsed)
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : "Format JSON tidak valid")
    }
  }

  const handleFormatJson = () => {
    if (!jsonText.trim()) return
    try {
      const parsed = JSON.parse(jsonText)
      const pretty = JSON.stringify(parsed, null, 2)
      setJsonText(pretty)
      setJsonError(null)
      onChange(parsed)
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : "Format JSON tidak valid")
    }
  }

  switch (type) {
    case "json":
      return (
        <div className="space-y-2">
          {label && (
            <Label htmlFor={fieldId}>
              {label}
              {required && <span className="text-destructive ml-1">*</span>}
            </Label>
          )}
          <div className="relative">
            <Code className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Textarea
              id={fieldId}
              value={jsonText}
              onFocus={() => setIsEditingJson(true)}
              onBlur={() => setIsEditingJson(false)}
              onChange={(e) => handleJsonChange(e.target.value)}
              placeholder={placeholder || '{\n  "key": "value"\n}'}
              rows={6}
              required={required}
              disabled={disabled}
              aria-invalid={Boolean(jsonError || error)}
              className={cn(
                "font-mono text-xs pl-9 rounded-xl",
                (jsonError || error) && "border-destructive focus-visible:ring-destructive",
              )}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            {jsonError ? (
              <p role="alert" className="text-xs text-destructive flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>JSON tidak valid: {jsonError}</span>
              </p>
            ) : error ? (
              <p className="text-xs text-destructive">{error}</p>
            ) : (
              <p className="text-xs text-muted-foreground">Masukkan data JSON yang valid</p>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || !jsonText.trim() || Boolean(jsonError)}
              onClick={handleFormatJson}
              className="h-7 rounded-lg text-[11px] font-semibold gap-1 shrink-0"
            >
              <Wand2 className="h-3 w-3" /> Rapikan JSON
            </Button>
          </div>
        </div>
      )

    case "color": {
      const colorStr = typeof value === "string" ? value : ""
      const pickerValue = HEX_COLOR_RE.test(colorStr) ? colorStr : "#000000"
      return (
        <div className="space-y-2">
          {label && (
            <Label htmlFor={fieldId}>
              {label}
              {required && <span className="text-destructive ml-1">*</span>}
            </Label>
          )}
          <div className="flex items-center gap-2">
            <Input
              type="color"
              aria-label="Pemilih warna"
              value={pickerValue}
              onChange={(e) => onChange(e.target.value)}
              disabled={disabled}
              className="w-16 h-10 p-1 rounded-xl cursor-pointer shrink-0"
            />
            <Input
              id={fieldId}
              value={colorStr}
              onChange={(e) => onChange(e.target.value)}
              placeholder="#000000"
              required={required}
              disabled={disabled}
              aria-invalid={Boolean(error)}
              className="flex-1 h-10 rounded-xl font-mono text-xs"
            />
            {colorStr && !disabled && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Hapus warna"
                onClick={() => onChange("")}
                className="h-10 w-10 shrink-0 rounded-xl text-muted-foreground hover:text-destructive"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
          {error ? (
            <p className="text-xs text-destructive">{error}</p>
          ) : (
            <p className="text-xs text-muted-foreground">Pilih warna atau masukkan kode hex (contoh: #2563EB)</p>
          )}
        </div>
      )
    }

    case "location": {
      const loc = typeof value === "object" && value !== null ? (value as { lat?: number; lng?: number }) : {}
      const hasCoords = loc.lat !== undefined || loc.lng !== undefined
      return (
        <div className="space-y-2">
          {label && (
            <Label>
              {label}
              {required && <span className="text-destructive ml-1">*</span>}
            </Label>
          )}

          <div className={disabled ? "pointer-events-none opacity-60" : undefined} aria-disabled={disabled}>
            <MapPicker value={loc} onChange={(next) => { if (!disabled) onChange(next) }} />
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <div className="relative">
              <MapPin className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                type="number"
                step="0.000001"
                aria-label="Latitude"
                placeholder="Latitude"
                disabled={disabled}
                value={loc.lat !== undefined ? String(loc.lat) : ""}
                onChange={(e) => {
                  const current = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
                  const parsed = e.target.value === "" ? undefined : parseFloat(e.target.value)
                  onChange({
                    ...current,
                    lat: parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined,
                  })
                }}
                required={required}
                className="pl-9 h-10 rounded-xl text-xs"
              />
            </div>
            <div className="relative">
              <MapPin className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                type="number"
                step="0.000001"
                aria-label="Longitude"
                placeholder="Longitude"
                disabled={disabled}
                value={loc.lng !== undefined ? String(loc.lng) : ""}
                onChange={(e) => {
                  const current = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
                  const parsed = e.target.value === "" ? undefined : parseFloat(e.target.value)
                  onChange({
                    ...current,
                    lng: parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined,
                  })
                }}
                required={required}
                className="pl-9 h-10 rounded-xl text-xs"
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Pilih lokasi di peta atau gunakan fitur cari</p>
            {hasCoords && !disabled && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onChange({})}
                className="h-7 rounded-lg text-[11px] text-muted-foreground hover:text-destructive gap-1"
              >
                <X className="h-3 w-3" /> Hapus Pin
              </Button>
            )}
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
      )
    }

    default:
      return null
  }
}
