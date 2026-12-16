"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Fingerprint, Link as LinkIcon, Link2Off } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
import { useState, useEffect, useId, useRef } from "react"
import { cn } from "@/lib/utils"

/**
 * Generates a URL-friendly slug from a string (Client-side version)
 */
export function slugify(text: string): string {
  if (!text) return ""
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w-]+/g, "")
    .replace(/--+/g, "-")
    .replace(/^-+/, "")
    .replace(/-+$/, "")
}

interface SlugFieldProps {
  id?: string
  value: string
  onChange: (value: string) => void
  required?: boolean
  disabled?: boolean
  error?: string
  label?: string | React.ReactNode
  placeholder?: string
  sourceValue?: string
  autoGenerate?: boolean
}

export function SlugField({
  id,
  value,
  onChange,
  required,
  disabled = false,
  error,
  label,
  placeholder,
  sourceValue,
  autoGenerate: initialAutoGenerate = true,
}: SlugFieldProps) {
  const fallbackId = useId()
  const inputId = id || fallbackId
  const [isAuto, setIsAuto] = useState(initialAutoGenerate && !value)
  const lastGeneratedRef = useRef<string | null>(null)

  // If an existing saved slug hydrates asynchronously, switch to manual mode instead of overwriting it
  useEffect(() => {
    if (value && value !== lastGeneratedRef.current && isAuto) {
      const fromSource = sourceValue ? slugify(sourceValue) : ""
      if (value !== fromSource) {
        setIsAuto(false)
      }
    }
  }, [value, sourceValue, isAuto])

  useEffect(() => {
    if (disabled || !isAuto || !sourceValue) return
    const newSlug = slugify(sourceValue)
    if (newSlug && newSlug !== value) {
      lastGeneratedRef.current = newSlug
      onChange(newSlug)
    }
  }, [sourceValue, isAuto, value, onChange, disabled])

  const handleManualChange = (newValue: string) => {
    setIsAuto(false)
    lastGeneratedRef.current = null
    onChange(newValue)
  }

  const toggleAuto = () => {
    const nextAuto = !isAuto
    setIsAuto(nextAuto)
    if (nextAuto && sourceValue) {
      const generated = slugify(sourceValue)
      lastGeneratedRef.current = generated
      onChange(generated)
    }
  }

  const hasLabel = Boolean(label)

  return (
    <div className="space-y-1.5">
      {hasLabel && (
        <div className="flex items-center justify-between gap-2">
          {typeof label === "string" ? (
            <Label htmlFor={inputId} className="text-xs font-bold">
              {label} {required && <span className="text-destructive">*</span>}
            </Label>
          ) : (
            label
          )}
        </div>
      )}
      <div className="relative flex items-center gap-1.5">
        <div className="relative flex-1">
          <Fingerprint className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            id={inputId}
            value={value || ""}
            onChange={(e) => handleManualChange(e.target.value)}
            placeholder={placeholder || "masukkan-slug-di-sini"}
            required={required}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            className={cn(
              "pl-9 h-10 rounded-xl font-mono text-xs",
              isAuto
                ? "bg-emerald-500/5 border-emerald-500/30"
                : "bg-background border-border/80",
              error && "border-destructive focus-visible:ring-destructive",
            )}
          />
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              className={cn(
                "h-10 px-2.5 text-[11px] font-semibold gap-1.5 rounded-xl shrink-0 transition-colors cursor-pointer",
                isAuto
                  ? "text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/5 hover:bg-emerald-500/10"
                  : "text-muted-foreground border-border/80 hover:text-foreground hover:bg-muted/40",
              )}
              onClick={toggleAuto}
            >
              {isAuto ? (
                <>
                  <LinkIcon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Otomatis</span>
                </>
              ) : (
                <>
                  <Link2Off className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Manual</span>
                </>
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {isAuto ? "Slug mengikuti judul secara otomatis — klik untuk mode manual" : "Mode manual — klik untuk sinkron otomatis dari judul"}
          </TooltipContent>
        </Tooltip>
      </div>
      {error && hasLabel && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
