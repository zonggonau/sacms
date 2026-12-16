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
      {/* IMPORTANT: Never coalesce `undefined` to `null` here (`session ?? null`).
          In NextAuth v4, `props.session !== undefined` sets `hasInitialSession = true`,
          which skips `/api/auth/session` completely and locks `useSession()` to
          `status: "unauthenticated"` across every client page when RootLayout
          omits `session` for static/ISR compatibility. */}
      <NextAuthSessionProvider session={session} refetchOnWindowFocus={false}>
        <TooltipProvider delayDuration={300}>
          {children}
        </TooltipProvider>
      </NextAuthSessionProvider>
    </ThemeProvider>
  )
}
