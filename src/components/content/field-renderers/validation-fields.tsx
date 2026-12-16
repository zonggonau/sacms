"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

interface ValidationFieldProps {
  id?: string
  value: string
  onChange: (value: string) => void
  required?: boolean
  disabled?: boolean
  error?: string
  placeholder?: string
  label?: string
  type?: "email" | "password" | "uid"
}

export function ValidationField({
  id,
  value,
  onChange,
  required,
  disabled = false,
  error,
  placeholder,
  label,
  type = "email",
}: ValidationFieldProps) {
  const getInputType = () => {
    switch (type) {
      case "email":
        return "email"
      case "password":
        return "password"
      case "uid":
        return "text"
      default:
        return "text"
    }
  }

  const getPlaceholder = () => {
    if (placeholder) return placeholder
    switch (type) {
      case "email":
        return "Masukkan alamat email..."
      case "password":
        return "Masukkan kata sandi..."
      case "uid":
        return "Masukkan kode / pengenal unik..."
      default:
        return "Masukkan nilai..."
    }
  }

  return (
    <div className="space-y-1.5">
      {label && <Label htmlFor={id} className="text-xs font-bold">{label}</Label>}
      <Input
        id={id}
        type={getInputType()}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={getPlaceholder()}
        required={required}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        autoComplete={type === "password" ? "new-password" : type === "email" ? "email" : "off"}
        className={cn(
          "h-10 rounded-xl text-xs",
          type === "uid" && "font-mono",
          error && "border-destructive focus-visible:ring-destructive",
        )}
      />
    </div>
  )
}