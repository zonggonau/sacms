"use client"

import { useId, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Globe, ExternalLink, CheckCircle2, AlertCircle } from "lucide-react"
import { cn } from "@/lib/utils"

interface UrlFieldProps {
  value: string
  onChange: (value: string) => void
  label?: string | React.ReactNode
  placeholder?: string
  required?: boolean
  disabled?: boolean
  error?: string
}

const URL_PATTERN = /^(https?:\/\/|mailto:|tel:)[\S]+$/i

export function UrlField({
  value,
  onChange,
  label,
  placeholder = "https://example.com",
  required = false,
  disabled = false,
  error,
}: UrlFieldProps) {
  const inputId = useId()
  const [touched, setTouched] = useState(false)

  const isValid = !value || URL_PATTERN.test(value)
  const showError = touched && value && !isValid

  const handleBlur = () => {
    setTouched(true)
    const trimmed = (value || "").trim()
    if (trimmed.startsWith("www.")) {
      onChange(`https://${trimmed}`)
    }
  }

  const openUrl = () => {
    if (value && isValid) {
      window.open(value, "_blank", "noopener,noreferrer")
    }
  }

  return (
    <div className="space-y-2">
      {label &&
        (typeof label === "string" ? (
          <Label htmlFor={inputId} className={cn(error || showError ? "text-destructive" : "")}>
            {label}
            {required && <span className="text-destructive ml-1">*</span>}
          </Label>
        ) : (
          label
        ))}
      <div className="relative flex gap-1.5">
        <div className="relative flex-1">
          <Globe className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            id={inputId}
            type="url"
            value={value || ""}
            onChange={(e) => onChange(e.target.value)}
            onBlur={handleBlur}
            placeholder={placeholder}
            required={required}
            disabled={disabled}
            aria-invalid={Boolean(error || showError)}
            className={cn(
              "pl-9 pr-9 h-10 rounded-xl border-border/80 font-mono text-xs",
              (showError || error) && "border-destructive focus-visible:ring-destructive",
            )}
          />
          {value && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
              {isValid ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <AlertCircle className="h-4 w-4 text-destructive" />
              )}
            </div>
          )}
        </div>
        {value && isValid && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Buka tautan di tab baru"
            className="h-10 w-10 rounded-xl shrink-0"
            onClick={openUrl}
            title="Buka tautan di tab baru"
          >
            <ExternalLink className="h-4 w-4" />
          </Button>
        )}
      </div>
      {showError && (
        <p className="text-xs text-destructive flex items-center gap-1">
          <AlertCircle className="h-3 w-3" />
          URL harus dimulai dengan http://, https://, mailto:, atau tel:
        </p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
