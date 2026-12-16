"use client"

import { MessageCircle } from "lucide-react"
import { cn } from "@/lib/utils"

interface WhatsAppButtonProps {
  phone: string
  message?: string
  label?: string
  isActive: boolean
}

export function WhatsAppButton({ phone, message, label, isActive }: WhatsAppButtonProps) {
  if (!isActive || !phone) return null

  // Helper to strip HTML tags and common entities
  const cleanMessage = (html: string) => {
    if (!html) return ""
    return html
      .replace(/<[^>]*>?/gm, '') // Strip HTML tags
      .replace(/&nbsp;/g, ' ')    // Replace &nbsp;
      .replace(/&amp;/g, '&')     // Replace &amp;
      .replace(/&quot;/g, '"')    // Replace &quot;
      .replace(/&lt;/g, '<')      // Replace &lt;
      .replace(/&gt;/g, '>')      // Replace &gt;
      .trim()
  }

  const waUrl = `https://wa.me/${phone.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(cleanMessage(message || ""))}`

  return (
    <a
      href={waUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label || "Hubungi kami lewat WhatsApp"}
      className={cn(
        "fixed bottom-6 right-6 z-40 flex items-center gap-2 h-12 px-4 rounded-full border border-border/80 bg-card/95 backdrop-blur-md text-foreground shadow-lg hover:shadow-xl hover:border-primary/40 transition-all group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      )}
    >
      <MessageCircle className="w-5 h-5 text-primary shrink-0" />
      {label && (
        <span className="font-semibold text-xs max-w-0 overflow-hidden group-hover:max-w-xs group-focus-visible:max-w-xs transition-all duration-300 ease-in-out whitespace-nowrap">
          {label}
        </span>
      )}
    </a>
  )
}
