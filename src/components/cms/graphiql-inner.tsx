"use client"

import { useState, useMemo, useRef, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Play, Loader2, Copy, Check, BookOpen, AlertCircle, RotateCcw } from "lucide-react"
import { copyToClipboard } from "@/lib/clipboard"

const STARTER_QUERY = `query WorkspaceRoot {
  __typename
}`

const INTROSPECTION_QUERY = `query IntrospectTypes {
  __schema {
    queryType { name fields { name description } }
    mutationType { name fields { name description } }
  }
}`

interface GraphiQLInnerProps {
  endpoint: string
  /** Pre-fills request headers, e.g. { Authorization: "Bearer cf_..." }. */
  headers?: Record<string, string>
}

/**
 * Self-hosted interactive GraphQL Playground (zero third-party CDN scripts).
 * Replaces the previous unpinned Apollo Sandbox `_latest` remote script,
 * eliminating same-origin supply-chain script execution inside the
 * authenticated dashboard.
 */
export default function GraphiQLInner({ endpoint, headers }: GraphiQLInnerProps) {
  const [query, setQuery] = useState(STARTER_QUERY)
  const [variablesText, setVariablesText] = useState("{}")
  const [includeCookies, setIncludeCookies] = useState(false)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [responseText, setResponseText] = useState<string>("")
  const [responseMeta, setResponseMeta] = useState<{ status: number; durationMs: number; ok: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const activeHeaders = useMemo(() => headers || {}, [headers])
  const hasAuthHeader = Boolean(activeHeaders.Authorization || activeHeaders.authorization)

  const executeQuery = async (overrideQuery?: string) => {
    const q = overrideQuery ?? query
    setLoading(true)
    setError(null)
    let parsedVariables: Record<string, unknown> | undefined
    const trimmedVars = variablesText.trim()
    if (trimmedVars) {
      try {
        const parsed = JSON.parse(trimmedVars)
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          parsedVariables = parsed as Record<string, unknown>
        } else {
          setError("Variables harus berupa JSON object, mis. {\"limit\": 5}")
          setLoading(false)
          return
        }
      } catch {
        setError("Format JSON Variables tidak valid.")
        setLoading(false)
        return
      }
    }

    const start = performance.now()
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: includeCookies ? "include" : "omit",
        headers: {
          "Content-Type": "application/json",
          ...activeHeaders,
        },
        body: JSON.stringify({ query: q, variables: parsedVariables }),
      })
      const durationMs = Math.round(performance.now() - start)
      const text = await res.text()
      let formatted = text
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2)
      } catch {
        // Keep raw text for non-JSON responses
      }
      setResponseText(formatted)
      setResponseMeta({ status: res.status, durationMs, ok: res.ok })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghubungi endpoint GraphQL.")
      setResponseMeta(null)
    } finally {
      setLoading(false)
    }
  }

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const handleCopyQuery = () => {
    copyToClipboard(query)
    setCopied(true)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="flex h-full min-h-[540px] w-full flex-col bg-background">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 bg-muted/30">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            size="sm"
            onClick={() => executeQuery()}
            disabled={loading || !query.trim()}
            className="h-8 gap-1.5 font-semibold"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Jalankan Query
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setQuery(INTROSPECTION_QUERY)
              executeQuery(INTROSPECTION_QUERY)
            }}
            disabled={loading}
            className="h-8 gap-1.5 text-xs"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Inspeksi Schema
          </Button>
          <label className="flex min-w-0 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={includeCookies}
              onChange={(e) => setIncludeCookies(e.target.checked)}
              className="h-3.5 w-3.5 shrink-0"
            />
            Jalankan dengan sesi login saya
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          {!hasAuthHeader && !includeCookies && (
            <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-600 dark:text-amber-400">
              Pilih API Key atau centang sesi login
            </Badge>
          )}
          <Button type="button" variant="ghost" size="sm" className="h-8 gap-1 text-xs" onClick={handleCopyQuery}>
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Tersalin" : "Salin Query"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1 text-xs"
            onClick={() => {
              setQuery(STARTER_QUERY)
              setVariablesText("{}")
              setError(null)
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
        </div>
      </div>

      {/* Split Editor & Response Pane */}
      <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border">
        {/* Left: Query & Variables */}
        <div className="flex flex-col min-h-0 p-3 gap-3">
          <div className="flex flex-col flex-1 min-h-[240px] gap-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <span>GraphQL Query / Mutation</span>
              <span className="font-mono font-normal normal-case truncate max-w-[60%]">{endpoint}</span>
            </div>
            <Textarea
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault()
                  executeQuery()
                }
              }}
              spellCheck={false}
              className="flex-1 min-h-[220px] resize-none font-mono text-xs leading-relaxed bg-muted/20"
              placeholder="Tulis GraphQL query Anda... (Ctrl+Enter untuk menjalankan)"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Variables (JSON)
            </span>
            <Textarea
              value={variablesText}
              onChange={(e) => setVariablesText(e.target.value)}
              spellCheck={false}
              rows={4}
              className="resize-none font-mono text-xs bg-muted/20"
              placeholder="{}"
            />
          </div>
        </div>

        {/* Right: Response Output */}
        <div className="flex flex-col min-h-0 p-3 gap-2">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            <span>Response</span>
            {responseMeta && (
              <div className="flex items-center gap-2 font-mono">
                <Badge
                  variant={responseMeta.ok ? "outline" : "destructive"}
                  className={responseMeta.ok ? "border-emerald-500/40 text-emerald-600 dark:text-emerald-400 text-[10px]" : "text-[10px]"}
                >
                  HTTP {responseMeta.status}
                </Badge>
                <span className="text-[11px] font-normal">{responseMeta.durationMs}ms</span>
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* eslint-disable-next-line no-restricted-syntax -- deliberate dark code output window */}
          <pre className="flex-1 min-h-[300px] overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3.5 font-mono text-xs leading-relaxed text-zinc-200">
            <code>
              {responseText || '// Klik "Jalankan Query" (atau tekan Ctrl+Enter) untuk melihat hasil respons GraphQL.'}
            </code>
          </pre>
        </div>
      </div>
    </div>
  )
}
