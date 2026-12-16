"use client"

import type { Session } from "next-auth"
import { SessionProvider as NextAuthSessionProvider } from "next-auth/react"
import { ThemeProvider } from "next-themes"
import { TooltipProvider } from "@/components/ui/tooltip"

export function Providers({
  children,
  session,
}: {
  children: React.ReactNode
  session?: Session | null
}) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <NextAuthSessionProvider session={session ?? null} refetchOnWindowFocus={false}>
        <TooltipProvider delayDuration={300}>
          {children}
        </TooltipProvider>
      </NextAuthSessionProvider>
    </ThemeProvider>
  )
}
