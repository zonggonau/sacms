"use client"

import dynamic from "next/dynamic"
const RichTextEditor = dynamic(() => import("@/components/rich-text-editor").then(mod => mod.RichTextEditor), { ssr: false })
import { Label } from "@/components/ui/label"
import type { AiFormTarget } from "@/lib/content/field-ai"

interface RichTextFieldProps {
  value: string
  onChange: (value: string) => void
  label?: string
  placeholder?: string
  required?: boolean
  error?: string
  disabled?: boolean
  tenantSlug?: string
  documentId?: string
  fieldSlug?: string
  formTarget?: AiFormTarget
  aiContext?: Record<string, string>
}

export function RichTextField({
  value,
  onChange,
  label,
  placeholder = "Mulai menulis konten...",
  required = false,
  error,
  disabled = false,
  tenantSlug,
  documentId,
  fieldSlug,
  formTarget,
  aiContext,
}: RichTextFieldProps) {
  return (
    <div className="space-y-2">
      {label && (
        <Label className={error ? "text-destructive" : ""}>
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}
      <div className={`border border-border/80 rounded-2xl overflow-hidden shadow-xs ${error ? "border-destructive" : ""}`}>
        <RichTextEditor
          value={value || ""}
          onChange={onChange}
          placeholder={placeholder}
          minHeight={300}
          disabled={disabled}
          tenantSlug={tenantSlug}
          documentId={documentId}
          fieldSlug={fieldSlug}
          formTarget={formTarget}
          aiContext={aiContext}
        />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
