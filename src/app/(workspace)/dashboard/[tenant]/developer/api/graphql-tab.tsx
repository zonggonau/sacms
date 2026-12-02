"use client"

import { useState, useEffect } from "react"
import { GraphiQLWrapper } from "@/components/cms/graphiql-wrapper"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Key, Sparkles } from "lucide-react"
import Link from "next/link"

interface GraphQLTabProps {
  tenantSlug: string
  selectedToken?: string
}

export function GraphQLTab({ tenantSlug, selectedToken }: GraphQLTabProps) {
  const [origin, setOrigin] = useState("")

  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  const endpoint = `${origin}/api/public/${tenantSlug}/graphql`
  const headers = selectedToken?.trim() ? { Authorization: `Bearer ${selectedToken.trim()}` } : undefined

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-pink-500/10 text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-foreground">GraphQL Endpoint:</span>
                <code className="min-w-0 rounded-lg border border-border/60 bg-muted/50 px-2 py-0.5 font-mono text-xs font-semibold text-primary [overflow-wrap:anywhere]">
                  {endpoint}
                </code>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {selectedToken?.trim()
                  ? "Header Authorization sudah otomatis terisi di panel Headers Sandbox bawah, dari token yang dipakai di tab REST Explorer."
                  : <>Belum ada token dipilih di tab REST Explorer — tambahkan header <code className="bg-muted px-1 py-0.5 rounded font-mono text-[10px] text-foreground font-semibold">Authorization: Bearer &lt;TOKEN&gt;</code> manual di panel Headers Sandbox bawah.</>}
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" className="h-8 rounded-xl text-xs font-bold shrink-0 border-border/80" asChild>
            <Link href={`/dashboard/${tenantSlug}/developer/api-keys`}>
              <Key className="w-3.5 h-3.5 mr-1.5 text-primary" />
              Kelola Token
            </Link>
          </Button>
        </CardContent>
      </Card>

      <div className="h-[650px] border border-border/80 rounded-2xl overflow-hidden bg-background shadow-xs" style={{ isolation: "isolate" }}>
        <GraphiQLWrapper endpoint={endpoint} headers={headers} />
      </div>
    </div>
  )
}
