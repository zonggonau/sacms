"use client"

import { MessageCircle } from "lucide-react"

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
      title={label}
      className="fixed bottom-5 right-5 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-border bg-background text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <MessageCircle className="h-5 w-5" aria-hidden />
    </a>
  )
}
