"use client"

import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Eye, EyeOff, KeyRound, RefreshCw } from "lucide-react"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

interface PasswordFieldProps {
  id?: string
  value: string
  onChange: (value: string) => void
  required?: boolean
  disabled?: boolean
  error?: string
  isEditMode?: boolean
  placeholder?: string
}

export function PasswordField({
  id,
  value,
  onChange,
  required,
  disabled = false,
  error,
  isEditMode = false,
  placeholder,
}: PasswordFieldProps) {
  const [showPassword, setShowPassword] = useState(false)

  const generatePassword = () => {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*"
    const bytes = new Uint32Array(16)
    crypto.getRandomValues(bytes)
    let pass = ""
    for (let i = 0; i < bytes.length; i++) {
      pass += chars.charAt(bytes[i] % chars.length)
    }
    onChange(pass)
    setShowPassword(true)
  }

  return (
    <div className="space-y-1.5">
      <div className="flex w-full items-center gap-2 relative group">
        <div className="relative flex-1">
          <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            id={id}
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={value || ""}
            onChange={(e) => onChange(e.target.value)}
            required={required && !isEditMode}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            placeholder={
              placeholder ||
              (isEditMode ? "Biarkan kosong untuk mempertahankan kata sandi lama..." : "Masukkan kata sandi...")
            }
            className={cn(
              "pl-9 pr-10 h-10 rounded-xl font-mono text-xs tracking-wider",
              error && "border-destructive focus-visible:ring-destructive",
            )}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 w-7 text-muted-foreground hover:text-foreground rounded-lg"
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </Button>
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={disabled}
              aria-label="Buat kata sandi acak"
              onClick={generatePassword}
              className="h-10 w-10 rounded-xl shrink-0"
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <p>Buat kata sandi acak</p>
          </TooltipContent>
        </Tooltip>
      </div>
      {isEditMode && !value && (
        <p className="text-[11px] text-muted-foreground">
          Kata sandi tersimpan terenkripsi. Isi hanya jika ingin mengganti kata sandi.
        </p>
      )}
    </div>
  )
}
