"use client"

import { useState, KeyboardEvent } from "react"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { X, Hash } from "lucide-react"
import { cn } from "@/lib/utils"

interface TagsFieldProps {
  value: string[] | string | null
  onChange: (value: string[]) => void
  placeholder?: string
  disabled?: boolean
  className?: string
}

export function TagsField({
  value,
  onChange,
  placeholder = "Ketik tag lalu tekan Enter...",
  disabled = false,
  className,
}: TagsFieldProps) {
  const [inputValue, setInputValues] = useState("")

  const tags = Array.isArray(value)
    ? value.map((t) => String(t).trim()).filter(Boolean)
    : typeof value === "string" && value.trim() !== ""
      ? value.split(",").map((t) => t.trim()).filter(Boolean)
      : []

  const addTag = (rawInput?: string) => {
    if (disabled) return
    const source = rawInput ?? inputValue
    const pieces = source
      .split(",")
      .map((item) => item.trim().replace(/^#/, ""))
      .filter(Boolean)
    if (pieces.length === 0) {
      setInputValues("")
      return
    }
    const next = [...tags]
    for (const piece of pieces) {
      if (!next.includes(piece)) next.push(piece)
    }
    onChange(next)
    setInputValues("")
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault()
      addTag()
    } else if (e.key === "Backspace" && !inputValue && tags.length > 0) {
      removeTag(tags.length - 1)
    }
  }

  const removeTag = (index: number) => {
    if (disabled) return
    const newTags = tags.filter((_, i) => i !== index)
    onChange(newTags)
  }

  return (
    <div className={cn("space-y-3", className)}>
      <div className="relative">
        <div className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
          <Hash className="h-4 w-4" />
        </div>
        <Input
          value={inputValue}
          onChange={(e) => setInputValues(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => addTag()}
          disabled={disabled}
          placeholder={tags.length === 0 ? placeholder : "Tambah tag lagi..."}
          className="pl-9 h-10 rounded-xl bg-background border border-border/80 focus-visible:ring-primary/20 text-xs font-medium"
        />
      </div>

      {tags.length > 0 && (
        <div className="flex flex-wrap gap-2 animate-in fade-in slide-in-from-top-1 duration-300">
          {tags.map((tag, index) => (
            <Badge
              key={`${tag}-${index}`}
              variant="secondary"
              className="pl-2.5 pr-1.5 py-1 h-7 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 border border-primary/20 flex items-center gap-1 group transition-all"
            >
              <span className="text-[11px] font-bold">#{tag}</span>
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Hapus tag ${tag}`}
                  onClick={() => removeTag(index)}
                  className="rounded-full p-0.5 hover:bg-primary/20 text-primary/70 hover:text-primary transition-colors cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </Badge>
          ))}
        </div>
      )}

      <p className="text-[10px] text-muted-foreground italic ml-1">
        Tekan <span className="font-bold bg-muted px-1.5 py-0.5 rounded-md text-foreground">Enter</span> atau{" "}
        <span className="font-bold bg-muted px-1.5 py-0.5 rounded-md text-foreground">Koma</span> untuk menambahkan tag.
      </p>
    </div>
  )
}
