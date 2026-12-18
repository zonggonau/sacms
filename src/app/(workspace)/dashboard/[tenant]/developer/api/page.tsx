"use client"

import { useState, useEffect, useMemo, useTransition, Suspense } from "react"
import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { copyToClipboard } from "@/lib/clipboard"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectGroup,
  SelectLabel
} from "@/components/ui/select"
import { 
  Play, Copy, Check, Send, Globe, Database, 
  Terminal, Code2, Key, Loader2, RefreshCw,
  Info, Link as LinkIcon, FileDown, Sparkles,
  Layers, ExternalLink, CheckCircle2, AlertCircle, Clock,
  BookOpen, FileCode
} from "lucide-react"
import { JsonViewer } from "@/components/ui/json-viewer"
import { useToast } from "@/hooks/use-toast"
import { getContentTypesAction } from "@/actions/content-types"
import { getSingleTypesAction } from "@/actions/single-types"
import { getApiTokensAction } from "@/actions/api-keys"
import { resolveExplorerUrl } from "@/lib/api/explorer-url"
import { MEMBER_AUTH_ENDPOINTS, findMemberAuthEndpoint, matchMemberAuthEndpoint, memberAuthId, type MemberAuthEndpoint } from "@/lib/api/member-auth-endpoints"
import { recallApiTokenPlain } from "@/lib/api-token-storage"
import { cn } from "@/lib/utils"
import { GraphQLTab } from "./graphql-tab"
import { SwaggerTab } from "./swagger-tab"
import { SdkTab } from "./sdk-tab"

interface PrimaryApiToken {
  id: string
  tenantId: string
  name: string
  permissions: string[]
}

interface ContentType {
  id: string
  name: string
  slug: string
  fields?: any[]
}

interface SingleType {
  id: string
  name: string
  slug: string
  fields?: any[]
}

export default function ApiExplorerPage() {
  return (
    <Suspense fallback={
      <div className="p-8 space-y-6 max-w-7xl mx-auto">
        <Skeleton className="h-10 w-72 rounded-xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
      </div>
    }>
      <ApiExplorerContent />
    </Suspense>
  )
}

function ApiExplorerContent() {
  const { data: session, status } = useSession()
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const tenantSlug = params?.tenant as string
  const { toast } = useToast()

  const tabParam = searchParams.get("tab")
  const [activeTab, setActiveTab] = useState(tabParam || "rest")

  useEffect(() => {
    if (tabParam && ["rest", "graphql", "swagger", "sdk"].includes(tabParam)) {
      setActiveTab(tabParam)
    }
  }, [tabParam])

  const handleTabChange = (val: string) => {
    setActiveTab(val)
    const url = new URL(window.location.href)
    url.searchParams.set("tab", val)
    window.history.replaceState({}, "", url.toString())
  }

  const [method, setMethod] = useState("GET")
  const [endpoint, setEndpoint] = useState("")
  const [requestBody, setRequestBody] = useState('{\n  "data": {}\n}')

  const [response, setResponse] = useState<any>(null)
  const [responseStatus, setResponseStatus] = useState<number | null>(null)
  const [responseTime, setResponseTime] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)

  const [contentTypes, setContentTypes] = useState<ContentType[]>([])
  const [singleTypes, setSingleTypes] = useState<SingleType[]>([])
  const [schemaLoaded, setSchemaLoaded] = useState(false)
  const [primaryToken, setPrimaryToken] = useState<PrimaryApiToken | null>(null)
  const [selectedToken, setSelectedToken] = useState("")
  // Tokens of the member signed in through this explorer; kept in memory only.
  const [memberSession, setMemberSession] = useState<{ accessToken: string; refreshToken: string }>({ accessToken: "", refreshToken: "" })
  const authEndpoint = matchMemberAuthEndpoint(method, endpoint, tenantSlug)
  const hasBody = method === "POST" || method === "PUT" || method === "PATCH" || !!authEndpoint?.body

  const selectMemberAuth = (target: MemberAuthEndpoint) => {
    setMethod(target.method)
    setEndpoint(`/api/public/${tenantSlug}/auth/${target.path}`)
    const body = { ...target.body }
    for (const key of ["refreshToken", "keepRefreshToken"]) if (key in body) body[key] = memberSession.refreshToken
    setRequestBody(JSON.stringify(body, null, 2))
  }

  // "Coba" links on the Members page open one endpoint here.
  const linkedAuth = searchParams.get("auth")
  useEffect(() => {
    const target = findMemberAuthEndpoint(linkedAuth)
    if (target) selectMemberAuth(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedAuth])

  const [exportingOpenApi, setExportingOpenApi] = useState(false)
  const [exportingAiSkill, setExportingAiSkill] = useState(false)
  const [copiedResponse, setCopiedResponse] = useState(false)
  const [copiedSnippet, setCopiedSnippet] = useState(false)

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/login")
    }
  }, [status, router])

  // Fetch schema and tokens
  useEffect(() => {
    const fetchData = async () => {
      if (!tenantSlug || status !== "authenticated") return
      try {
        const [ctData, stData, tokensData] = await Promise.all([
          getContentTypesAction(tenantSlug),
          getSingleTypesAction(tenantSlug),
          getApiTokensAction(tenantSlug),
        ])

        if (ctData && !ctData.error) {
          const cts = ctData.contentTypes || []
          setContentTypes(cts)
          // Only default the endpoint once we know a real content type
          // exists — a tenant with zero content types has no valid
          // `/content/...` path at all, and defaulting to the bare
          // `/content` collection root (no slug) 404s every time, which
          // used to happen unconditionally before this schema fetch even
          // resolved. Leave the field empty instead; the placeholder and
          // Quick Path Generator guide the user once a schema exists.
          if (cts.length > 0) {
            setEndpoint((current) => current || `/api/public/${tenantSlug}/content/${cts[0].slug}`)
          }
        }
        setSchemaLoaded(true)

        if (stData && !stData.error) {
          setSingleTypes(stData.singleTypes || [])
        }

        // At most one primary (non-MCP) API token exists per tenant. The
        // server only ever stores its hash (see src/actions/api-keys.ts),
        // so the plaintext can only be known here if it was just
        // created/regenerated in THIS browser tab — recalled from
        // sessionStorage (see src/lib/api-token-storage.ts), written by
        // the API Keys page right after create/regenerate.
        if (tokensData && !tokensData.error && Array.isArray(tokensData.tokens) && tokensData.tokens.length > 0) {
          const t = tokensData.tokens[0]
          // This page only ever lists a regular, always-tenant-scoped API
          // key — tenantId is only ever null for the separate platform-level
          // "mcp-global-schema" token type, which never appears here.
          const primaryTenantId: string = t.tenantId || ""
          setPrimaryToken({ id: t.id, tenantId: primaryTenantId, name: t.name, permissions: Array.isArray(t.permissions) ? t.permissions.filter((p: unknown): p is string => typeof p === "string") : [] })
          const recalled = recallApiTokenPlain(primaryTenantId, t.id)
          if (recalled) setSelectedToken(recalled)
        }
      } catch (err) {
        console.error("Error fetching explorer data:", err)
      }
    }

    fetchData()
  }, [tenantSlug, status])

  const handleDownloadOpenApi = async () => {
    setExportingOpenApi(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/developer/openapi`)
      if (!res.ok) throw new Error("Gagal mengekspor OpenAPI")
      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${tenantSlug}-openapi.json`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
      toast({ title: "OpenAPI Berhasil Diekspor", description: `${tenantSlug}-openapi.json telah diunduh.` })
    } catch (err: any) {
      toast({ variant: "destructive", title: "Ekspor Gagal", description: err.message })
    } finally {
      setExportingOpenApi(false)
    }
  }

  const handleDownloadAiSkill = async () => {
    setExportingAiSkill(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/developer/ai-prompt`)
      if (!res.ok) throw new Error("Gagal mengunduh AI Skill")
      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${tenantSlug}-ai-skill.md`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
      toast({ title: "AI Skill Berhasil Diunduh", description: `${tenantSlug}-ai-skill.md telah diunduh.` })
    } catch (err: any) {
      toast({ variant: "destructive", title: "Download Gagal", description: err.message })
    } finally {
      setExportingAiSkill(false)
    }
  }

  const generateDummyDataForSlug = (cleanSlug: string, type: string) => {
    let dummyData: Record<string, any> = {}
    const targetFields = type === "content" 
      ? contentTypes.find((c: any) => c.slug === cleanSlug)?.fields 
      : singleTypes.find((s: any) => s.slug === cleanSlug)?.fields
      
    if (targetFields && Array.isArray(targetFields)) {
      targetFields.forEach((f: any) => {
        const fieldType = (f.type || "").toLowerCase()
        if (["text", "textarea", "richtext", "string", "markdown"].includes(fieldType)) {
          dummyData[f.slug] = `Contoh ${f.name || f.slug}`
        } else if (["slug", "uid"].includes(fieldType)) {
          dummyData[f.slug] = `contoh-${f.slug}`
        } else if (fieldType === "email") {
          dummyData[f.slug] = "user@example.com"
        } else if (fieldType === "url") {
          dummyData[f.slug] = "https://example.com"
        } else if (fieldType === "phone") {
          dummyData[f.slug] = "+628123456789"
        } else if (["number", "integer", "currency", "rating"].includes(fieldType)) {
          dummyData[f.slug] = 100
        } else if (fieldType === "boolean") {
          dummyData[f.slug] = true
        } else if (["date", "datetime", "daterange"].includes(fieldType)) {
          dummyData[f.slug] = new Date().toISOString()
        } else if (["relation", "media", "file"].includes(fieldType)) {
          dummyData[f.slug] = `sample_${f.slug}_id`
        } else if (fieldType === "json") {
          dummyData[f.slug] = { key: "value" }
        } else if (["tags", "hashtags", "multiselect", "mediamultiple"].includes(fieldType)) {
          dummyData[f.slug] = ["item_1", "item_2"]
        } else {
          dummyData[f.slug] = "contoh nilai"
        }
      })
      return dummyData
    }
    return null
  }

  const handleFormatJson = () => {
    try {
      const parsed = JSON.parse(requestBody)
      setRequestBody(JSON.stringify(parsed, null, 2))
      toast({ title: "JSON Diformat", description: "Struktur payload JSON telah dirapikan." })
    } catch {
      toast({ variant: "destructive", title: "Format Gagal", description: "Sintaks JSON tidak valid." })
    }
  }

  const handleQuickSelect = (value: string) => {
    const [m, type, slugPath] = value.split("|")
    if (type === "auth") {
      const target = findMemberAuthEndpoint(`${m}|${slugPath}`)
      if (target) selectMemberAuth(target)
      return
    }
    setMethod(m)
    
    if (type === "content") {
      setEndpoint(`/api/public/${tenantSlug}/content/${slugPath}`)
    } else if (type === "single") {
      setEndpoint(`/api/public/${tenantSlug}/single/${slugPath}`)
    }

    if (m === "POST" || m === "PUT") {
      const cleanSlug = slugPath.split("/")[0]
      const dummyData = generateDummyDataForSlug(cleanSlug, type)
      if (dummyData) {
        setRequestBody(JSON.stringify({ data: dummyData }, null, 2))
      } else {
        setRequestBody('{\n  "data": {}\n}')
      }
    } else {
      setRequestBody('{\n  "data": {}\n}')
    }
  }

  const handleMethodChange = (m: string) => {
    setMethod(m)
    if (m === "POST" || m === "PUT") {
      const parts = endpoint.split("/")
      const contentIndex = parts.indexOf("content")
      const singleIndex = parts.indexOf("single")
      
      let cleanSlug = ""
      let type = ""
      
      if (contentIndex !== -1 && parts.length > contentIndex + 1) {
        cleanSlug = parts[contentIndex + 1].split(/[/?#]/)[0]
        type = "content"
      } else if (singleIndex !== -1 && parts.length > singleIndex + 1) {
        cleanSlug = parts[singleIndex + 1].split(/[/?#]/)[0]
        type = "single"
      }
      
      if (cleanSlug) {
        const dummyData = generateDummyDataForSlug(cleanSlug, type)
        if (dummyData) {
          setRequestBody(JSON.stringify({ data: dummyData }, null, 2))
        }
      }
    } else if (!matchMemberAuthEndpoint(m, endpoint, tenantSlug)) {
      setRequestBody('{\n  "data": {}\n}')
    }
  }

  const handleSendRequest = async () => {
    if (!endpoint.trim()) {
      toast({
        variant: "destructive",
        title: "Endpoint Kosong",
        description: "Pilih rute dari Quick Path Generator atau ketik endpoint-nya dulu.",
      })
      return
    }

    const token = (authEndpoint ? (authEndpoint.auth === "member" ? memberSession.accessToken : "") : selectedToken).trim()
    if (authEndpoint?.auth === "member" && !token) {
      toast({
        variant: "destructive",
        title: "Login member dulu",
        description: "Endpoint ini butuh accessToken member. Jalankan POST auth/login di sini, atau tempel accessToken di atas.",
      })
      return
    }

    if (method !== "GET" && !authEndpoint && !token) {
      toast({
        variant: "destructive",
        title: "Autentikasi Diperlukan",
        description: "Operasi tulis (POST/PUT/PATCH/DELETE) memerlukan API Token dengan izin yang sesuai.",
      })
      return
    }

    const url = resolveExplorerUrl(endpoint, window.location.origin, tenantSlug)
    if (!url) {
      toast({
        variant: "destructive",
        title: "Endpoint tidak didukung",
        description: "Pilih endpoint API publik workspace ini melalui Quick Path Generator.",
      })
      return
    }

    setLoading(true)
    setResponse(null)
    setResponseStatus(null)
    setResponseTime(null)

    const startTime = performance.now()

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      }
      if (token) {
        headers["Authorization"] = `Bearer ${token}`
      }
      
      const options: RequestInit = { method, headers, redirect: "error" }
      
      if (hasBody) {
        try {
          const parsed = JSON.parse(requestBody)
          options.body = JSON.stringify(parsed)
          setRequestBody(JSON.stringify(parsed, null, 2))
        } catch {
          toast({
            variant: "destructive",
            title: "Payload JSON Tidak Valid",
            description: "Periksa kembali sintaks JSON di kolom request body.",
          })
          setLoading(false)
          return
        }
      }

      const res = await fetch(url, options)
      const endTime = performance.now()
      setResponseTime(Math.round(endTime - startTime))
      setResponseStatus(res.status)

      const contentTypeHeader = res.headers.get("content-type") || ""
      if (contentTypeHeader.includes("application/json")) {
        const data = await res.json()
        setResponse(data)
        if (authEndpoint && res.ok && typeof data?.accessToken === "string") {
          setMemberSession({ accessToken: data.accessToken, refreshToken: typeof data.refreshToken === "string" ? data.refreshToken : "" })
        }
      } else {
        const text = await res.text()
        try {
          setResponse(JSON.parse(text))
        } catch {
          setResponse({ status: res.status, statusText: res.statusText, rawBody: text })
        }
      }

      if (res.ok) {
        toast({ title: `Sukses (${res.status})`, description: "Permintaan API berhasil diproses." })
      } else {
        toast({
          variant: "destructive",
          title: `Respon ${res.status}`,
          description: "Server mengembalikan status error.",
        })
      }
    } catch (error: any) {
      const endTime = performance.now()
      setResponseTime(Math.round(endTime - startTime))
      setResponseStatus(500)
      setResponse({ error: error.message || "Gagal menghubungi server" })
      toast({ variant: "destructive", title: "Koneksi Gagal", description: error.message })
    } finally {
      setLoading(false)
    }
  }

  const appendQueryParam = (param: string, title = "Ditambahkan ke URL") => {
    if (!endpoint.trim()) {
      toast({
        variant: "destructive",
        title: "Endpoint Kosong",
        description: "Pilih rute dari Quick Path Generator terlebih dahulu sebelum menambahkan parameter.",
      })
      return
    }
    const clean = endpoint.includes("?") ? `&${param}` : `?${param}`
    setEndpoint((prev) => `${prev}${clean}`)
    toast({ title, description: param })
  }

  const handleCopyResponse = () => {
    if (!response) return
    copyToClipboard(JSON.stringify(response, null, 2))
    setCopiedResponse(true)
    setTimeout(() => setCopiedResponse(false), 2000)
    toast({ title: "Tersalin!", description: "Respon JSON disalin ke clipboard." })
  }

  const generateCurlSnippet = () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000"
    const url = resolveExplorerUrl(endpoint, origin, tenantSlug)
    if (!url) return "Pilih endpoint API publik workspace ini."
    const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`
    
    let curl = `curl -X ${method} ${quote(url.href)}${authEndpoint?.auth === "none" ? "" : ` \\\n  -H 'Authorization: Bearer ${authEndpoint ? "MEMBER_ACCESS_TOKEN" : "YOUR_API_TOKEN"}'`} \\\n  -H 'Content-Type: application/json'`
    if (hasBody) {
      curl += ` \\\n  -d ${quote(requestBody)}`
    }
    return curl
  }

  const getMethodBadge = (m: string) => {
    switch (m) {
      case "GET":
        return <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-bold rounded-md">GET</Badge>
      case "POST":
        return <Badge className="bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20 text-[10px] font-bold rounded-md">POST</Badge>
      case "PUT":
        return <Badge className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-[10px] font-bold rounded-md">PUT</Badge>
      case "PATCH":
        return <Badge className="bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20 text-[10px] font-bold rounded-md">PATCH</Badge>
      case "DELETE":
        return <Badge className="bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20 text-[10px] font-bold rounded-md">DELETE</Badge>
      default:
        return <Badge variant="outline" className="text-[10px] font-bold">{m}</Badge>
    }
  }

  if (status === "loading") {
    return (
      <div className="flex flex-1 flex-col w-full">
        <div className="flex-1 bg-background text-foreground flex flex-col w-full">
          <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border/60">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <Skeleton className="h-8 w-52 rounded-xl" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <Skeleton className="h-3.5 w-80 max-w-full rounded-md" />
              </div>
              <div className="flex items-center gap-2.5">
                <Skeleton className="h-9 w-28 rounded-xl" />
                <Skeleton className="h-9 w-32 rounded-xl" />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 space-y-4">
                <Card className="border border-border/80 shadow-xs bg-card rounded-2xl p-5 space-y-4">
                  <Skeleton className="h-5 w-36 rounded-md" />
                  <Skeleton className="h-10 w-full rounded-xl" />
                  <Skeleton className="h-28 w-full rounded-xl" />
                </Card>
              </div>
              <div className="lg:col-span-7 space-y-4">
                <Card className="border border-border/80 shadow-xs bg-card rounded-2xl p-5 space-y-4">
                  <Skeleton className="h-5 w-40 rounded-md" />
                  <Skeleton className="h-44 w-full rounded-xl" />
                </Card>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col w-full">
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
          
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                  <Terminal className="h-4 w-4" />
                </div>
                <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">
                  API Explorer & Developer Portal
                </h1>
                <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-bold rounded-full">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse mr-1.5" />
                  Live Hub
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Pusat pengujian REST & GraphQL endpoint, dokumentasi interaktif OpenAPI, dan integrasi client SDK.
              </p>
            </div>

            {/* Header Action Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <Button 
                variant="outline" 
                size="sm"
                onClick={handleDownloadAiSkill}
                disabled={exportingAiSkill}
                className="h-9 rounded-xl text-xs font-bold border-border/80"
              >
                {exportingAiSkill ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 mr-1.5 text-primary" />}
                AI Skill Doc
              </Button>
              
              <Button 
                variant="outline" 
                size="sm"
                onClick={handleDownloadOpenApi}
                disabled={exportingOpenApi}
                className="h-9 rounded-xl text-xs font-bold border-border/80"
              >
                {exportingOpenApi ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5 mr-1.5 text-primary" />}
                OpenAPI Spec
              </Button>
            </div>
          </div>

          {/* Master Tabs */}
          <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-6">
            <div className="border-b border-border/60 pb-3">
              <TabsList className="bg-muted/40 border border-border/70 p-1 rounded-2xl grid grid-cols-2 md:grid-cols-4 max-w-2xl h-auto gap-1">
                <TabsTrigger value="rest" className="rounded-xl font-bold text-xs py-2 gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs">
                  <Play className="h-3.5 w-3.5" />
                  REST Explorer
                </TabsTrigger>
                <TabsTrigger value="graphql" className="rounded-xl font-bold text-xs py-2 gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs">
                  <Sparkles className="h-3.5 w-3.5" />
                  GraphQL Playground
                </TabsTrigger>
                <TabsTrigger value="swagger" className="rounded-xl font-bold text-xs py-2 gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs">
                  <FileCode className="h-3.5 w-3.5" />
                  OpenAPI Docs
                </TabsTrigger>
                <TabsTrigger value="sdk" className="rounded-xl font-bold text-xs py-2 gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs">
                  <BookOpen className="h-3.5 w-3.5" />
                  Client SDKs
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="rest" className="space-y-6">

          {/* Authentication Banner & Token Input */}
          <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
            <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
                  <Key className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-foreground">{authEndpoint ? "Token Member" : "Kredensial Autentikasi API"}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {authEndpoint
                      ? authEndpoint.auth === "none"
                        ? "Endpoint ini tidak memerlukan token."
                        : memberSession.accessToken
                        ? "Memakai accessToken member yang login. Berlaku 15 menit."
                        : "Jalankan POST auth/login dulu; accessToken terisi otomatis. API Key workspace tidak berlaku di sini."
                      : !primaryToken
                      ? "Belum ada API Key di workspace ini."
                      : selectedToken
                      ? "Otomatis terisi dari key yang baru dibuat."
                      : `Key "${primaryToken.name}" sudah ada, tapi nilai aslinya hanya ditampilkan sekali saat dibuat — salin dari tempat Anda menyimpannya, atau buat key baru di halaman API Keys.`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-1 md:max-w-md">
                <Input
                  aria-label={authEndpoint ? "accessToken member" : "API Key"}
                  value={authEndpoint ? memberSession.accessToken : selectedToken}
                  onChange={(e) => authEndpoint ? setMemberSession((s) => ({ ...s, accessToken: e.target.value })) : setSelectedToken(e.target.value)}
                  disabled={authEndpoint?.auth === "none"}
                  placeholder={authEndpoint ? "accessToken member" : "Masukkan API Key (cf_...)"}
                  className="font-mono text-xs bg-muted/20 border-border/80 rounded-xl h-9 text-foreground flex-1"
                />
                {!primaryToken && !authEndpoint && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 text-xs rounded-xl border-border/80 shrink-0 font-bold"
                    asChild
                  >
                    <Link href={`/dashboard/${tenantSlug}/developer/api-keys`}>
                      + Buat Key
                    </Link>
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Main 2-Column Explorer Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            
            {/* LEFT COLUMN: Request Builder & Reference */}
            <div className="lg:col-span-6 space-y-6">
              
              {/* Request Builder Card */}
              <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
                <CardHeader className="p-5 pb-3 border-b border-border/60 bg-muted/20">
                  <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-primary" />
                    Request Builder
                  </CardTitle>
                  <CardDescription className="text-xs text-muted-foreground mt-0.5">
                    Pilih skema atau ketik endpoint.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5 space-y-4">
                  
                  {/* Quick Path Generator */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <LinkIcon className="w-3.5 h-3.5 text-primary" /> Quick Path Generator
                    </Label>
                    <Select onValueChange={handleQuickSelect}>
                      <SelectTrigger className="h-9 rounded-xl text-xs bg-muted/20 border-border/80">
                        <SelectValue placeholder="Pilih rute otomatis dari skema..." />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl border-border bg-card">
                        <SelectGroup>
                          <SelectLabel className="text-[10px] uppercase font-bold text-muted-foreground px-3">
                            Collection Types
                          </SelectLabel>
                          {contentTypes.map((ct) => (
                            <SelectItem key={`get-${ct.id}`} value={`GET|content|${ct.slug}`} className="text-xs">
                              <span className="font-bold text-emerald-600 dark:text-emerald-400 mr-2 inline-block">GET</span> Daftar {ct.name}
                            </SelectItem>
                          ))}
                          {contentTypes.map((ct) => (
                            <SelectItem key={`post-${ct.id}`} value={`POST|content|${ct.slug}`} className="text-xs">
                              <span className="font-bold text-blue-600 dark:text-blue-400 mr-2 inline-block">POST</span> Buat {ct.name}
                            </SelectItem>
                          ))}
                        </SelectGroup>

                        {singleTypes.length > 0 && (
                          <SelectGroup>
                            <SelectLabel className="text-[10px] uppercase font-bold text-muted-foreground px-3 pt-2">
                              Single Types
                            </SelectLabel>
                            {singleTypes.map((st) => (
                              <SelectItem key={`get-st-${st.id}`} value={`GET|single|${st.slug}`} className="text-xs">
                                <span className="font-bold text-emerald-600 dark:text-emerald-400 mr-2 inline-block">GET</span> Baca {st.name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        )}

                        <SelectGroup>
                          <SelectLabel className="text-[10px] uppercase font-bold text-muted-foreground px-3 pt-2">
                            Member Auth (pengguna situs)
                          </SelectLabel>
                          {MEMBER_AUTH_ENDPOINTS.map((ep) => (
                            <SelectItem key={memberAuthId(ep)} value={`${ep.method}|auth|${ep.path}`} className="text-xs">
                              <span className="font-bold text-primary mr-2 inline-block">{ep.method}</span> {ep.desc}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* HTTP Method & Endpoint URL */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-foreground">Endpoint URL</Label>
                    <div className="flex gap-2">
                      <Select value={method} onValueChange={handleMethodChange}>
                        <SelectTrigger className="w-28 h-9 rounded-xl text-xs font-bold bg-background border-border/80 shrink-0">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="rounded-xl border-border bg-card">
                          <SelectItem value="GET" className="text-emerald-600 dark:text-emerald-400 font-bold text-xs">GET</SelectItem>
                          <SelectItem value="POST" className="text-blue-600 dark:text-blue-400 font-bold text-xs">POST</SelectItem>
                          <SelectItem value="PUT" className="text-amber-600 dark:text-amber-400 font-bold text-xs">PUT</SelectItem>
                          <SelectItem value="PATCH" className="text-violet-600 dark:text-violet-400 font-bold text-xs">PATCH</SelectItem>
                          <SelectItem value="DELETE" className="text-rose-600 dark:text-rose-400 font-bold text-xs">DELETE</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        value={endpoint}
                        onChange={(e) => setEndpoint(e.target.value)}
                        placeholder="/api/public/..."
                        className="font-mono text-xs bg-muted/20 border-border/80 rounded-xl h-9 text-foreground flex-1"
                      />
                    </div>
                    {schemaLoaded && contentTypes.length === 0 && singleTypes.length === 0 && !endpoint && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400">
                        Workspace ini belum punya Content Type atau Single Type — buat satu dulu di Developer Portal, lalu Quick Path Generator di atas akan terisi otomatis.
                      </p>
                    )}
                  </div>

                  {/* JSON Payload */}
                  {hasBody && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-semibold text-foreground">JSON Request Body</Label>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={handleFormatJson}
                          className="h-6 text-[11px] font-bold text-primary hover:bg-primary/10 rounded-lg px-2"
                        >
                          <Code2 className="w-3 h-3 mr-1" /> Rapikan JSON
                        </Button>
                      </div>
                      <Textarea
                        value={requestBody}
                        onChange={(e) => setRequestBody(e.target.value)}
                        rows={8}
                        className="font-mono text-xs bg-muted/20 border-border/80 rounded-xl p-3 text-foreground"
                      />
                    </div>
                  )}

                  {/* Send Request Button */}
                  <Button
                    onClick={handleSendRequest}
                    disabled={loading || !endpoint.trim()}
                    className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs h-10 rounded-xl shadow-xs"
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4 mr-2" />
                    )}
                    {loading ? "Memproses Request..." : "Kirim Request (Send Request)"}
                  </Button>

                </CardContent>
              </Card>

              {/* Interactive Query & Filter Cheat Sheet */}
              <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
                <CardHeader className="p-4 pb-2 border-b border-border/60 bg-muted/20 flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Database className="h-3.5 w-3.5 text-primary" />
                      Parameter & Filter Cheat Sheet
                    </CardTitle>
                    <CardDescription className="text-[11px] text-muted-foreground mt-0.5">
                      Klik parameter untuk menambahkannya ke URL.
                    </CardDescription>
                  </div>
                </CardHeader>

                <CardContent className="p-4 space-y-3">
                  <Tabs defaultValue="filters" className="w-full">
                    <TabsList className="bg-muted/40 border border-border/60 p-0.5 rounded-xl flex overflow-x-auto sm:grid sm:grid-cols-4 h-auto gap-0.5">
                      <TabsTrigger value="filters" className="rounded-lg text-[10px] font-bold py-1.5 px-2.5 whitespace-nowrap shrink-0">
                        Filters
                      </TabsTrigger>
                      <TabsTrigger value="pagination" className="rounded-lg text-[10px] font-bold py-1.5 px-2.5 whitespace-nowrap shrink-0">
                        Paging & Search
                      </TabsTrigger>
                      <TabsTrigger value="sort" className="rounded-lg text-[10px] font-bold py-1.5 px-2.5 whitespace-nowrap shrink-0">
                        Sort & Fields
                      </TabsTrigger>
                      <TabsTrigger value="relations" className="rounded-lg text-[10px] font-bold py-1.5 px-2.5 whitespace-nowrap shrink-0">
                        Populate & i18n
                      </TabsTrigger>
                    </TabsList>

                    {/* TAB 1: FILTERS */}
                    <TabsContent value="filters" className="space-y-2 pt-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {[
                          { op: "$eq", label: "Sama dengan", sample: "filters[title][$eq]=Tutorial" },
                          { op: "$ne", label: "Tidak sama", sample: "filters[status][$ne]=ARCHIVED" },
                          { op: "$gt / $gte", label: "Lebih besar (angka/tgl)", sample: "filters[price][$gte]=50000" },
                          { op: "$lt / $lte", label: "Lebih kecil (angka/tgl)", sample: "filters[stock][$lte]=10" },
                          { op: "$contains", label: "Mengandung teks", sample: "filters[title][$contains]=react" },
                          { op: "$startsWith", label: "Awalan teks", sample: "filters[slug][$startsWith]=blog-" },
                          { op: "$endsWith", label: "Akhiran teks", sample: "filters[email][$endsWith]=@gmail.com" },
                          { op: "$in", label: "Cocok list koma", sample: "filters[category][$in]=tech,news" },
                          { op: "$null", label: "Bernilai NULL", sample: "filters[cover][$null]=true" },
                          { op: "$notNull", label: "Tidak NULL", sample: "filters[cover][$notNull]=true" },
                        ].map((item, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => appendQueryParam(item.sample, "Parameter Ditambahkan")}
                            className="w-full text-left p-2 rounded-xl bg-muted/20 border border-border/50 hover:bg-primary/5 hover:border-primary/30 transition-all cursor-pointer group flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <div className="flex items-center justify-between w-full">
                              <code className="text-[10px] font-mono font-bold text-primary group-hover:underline">
                                {item.op}
                              </code>
                              <span className="text-[9px] text-muted-foreground group-hover:text-primary font-bold">+ Sisip</span>
                            </div>
                            <p className="text-[10px] text-muted-foreground line-clamp-1 mt-0.5">{item.label}</p>
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => appendQueryParam("filters[$or][0][category][$eq]=news&filters[$or][1][price][$lt]=10000", "Filter OR Ditambahkan")}
                        className="w-full text-left p-2.5 rounded-xl bg-muted/20 border border-border/50 hover:bg-primary/5 hover:border-primary/30 transition-all cursor-pointer group text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="flex items-center justify-between font-mono text-[10px]">
                          <span className="font-bold text-primary">Logika OR ($or):</span>
                          <span className="text-[9px] text-muted-foreground group-hover:text-primary font-bold">+ Sisip Query</span>
                        </div>
                        <code className="text-[10px] font-mono text-muted-foreground group-hover:text-foreground block truncate mt-0.5">
                          filters[$or][0][category][$eq]=news&filters[$or][1][price][$lt]=10000
                        </code>
                      </button>
                    </TabsContent>

                    {/* TAB 2: PAGINATION & SEARCH */}
                    <TabsContent value="pagination" className="space-y-2 pt-2">
                      {[
                        { title: "Pagination Halaman", code: "page=1&pageSize=25", desc: "Membatasi hasil ke halaman 1 dengan 25 item (maks: 100)" },
                        { title: "Pagination Format Terstruktur", code: "pagination[page]=1&pagination[pageSize]=25", desc: "Format nested, kompatibel dengan ekosistem headless CMS populer" },
                        { title: "Full-Text Search (FTS)", code: "search=kata_kunci", desc: "Pencarian full-text cepat di seluruh konten" },
                      ].map((item, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => appendQueryParam(item.code)}
                          className="w-full text-left p-2.5 rounded-xl bg-muted/20 border border-border/50 hover:bg-primary/5 hover:border-primary/30 transition-all cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-foreground">{item.title}</span>
                            <span className="text-[10px] text-muted-foreground group-hover:text-primary font-bold">+ Sisipkan</span>
                          </div>
                          <code className="text-[11px] font-mono text-primary block mt-0.5">{item.code}</code>
                          <p className="text-[10px] text-muted-foreground mt-0.5">{item.desc}</p>
                        </button>
                      ))}
                    </TabsContent>

                    {/* TAB 3: SORT & FIELDS */}
                    <TabsContent value="sort" className="space-y-2 pt-2">
                      {[
                        { title: "Sort Terbaru (Desc)", code: "sort=createdAt:desc", desc: "Urutkan berdasarkan waktu pembuatan terbaru" },
                        { title: "Sort Dynamic Field (Asc)", code: "sort=price:asc", desc: "Urutkan berdasarkan field data JSON (misal harga terendah)" },
                        { title: "Field Selection", code: "fields=title,slug,price", desc: "Hanya ambil kolom tertentu untuk menghemat payload data" },
                      ].map((item, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => appendQueryParam(item.code)}
                          className="w-full text-left p-2.5 rounded-xl bg-muted/20 border border-border/50 hover:bg-primary/5 hover:border-primary/30 transition-all cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-foreground">{item.title}</span>
                            <span className="text-[10px] text-muted-foreground group-hover:text-primary font-bold">+ Sisipkan</span>
                          </div>
                          <code className="text-[11px] font-mono text-primary block mt-0.5">{item.code}</code>
                          <p className="text-[10px] text-muted-foreground mt-0.5">{item.desc}</p>
                        </button>
                      ))}
                    </TabsContent>

                    {/* TAB 4: RELATIONS & I18N */}
                    <TabsContent value="relations" className="space-y-2 pt-2">
                      {[
                        { title: "Populate Semua Relasi", code: "populate=*", desc: "Ekspansi seluruh data relasi (author, category, tags)" },
                        { title: "Populate Relasi Spesifik", code: "populate=author,category", desc: "Ekspansi relasi tertentu saja" },
                        { title: "Filter Status (Full Access)", code: "status=DRAFT", desc: "Hanya untuk token full-access untuk melihat draft" },
                      ].map((item, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => appendQueryParam(item.code)}
                          className="w-full text-left p-2.5 rounded-xl bg-muted/20 border border-border/50 hover:bg-primary/5 hover:border-primary/30 transition-all cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-foreground">{item.title}</span>
                            <span className="text-[10px] text-muted-foreground group-hover:text-primary font-bold">+ Sisipkan</span>
                          </div>
                          <code className="text-[11px] font-mono text-primary block mt-0.5">{item.code}</code>
                          <p className="text-[10px] text-muted-foreground mt-0.5">{item.desc}</p>
                        </button>
                      ))}
                    </TabsContent>

                  </Tabs>
                </CardContent>
              </Card>

            </div>

            {/* RIGHT COLUMN: Response Inspector */}
            <div className="lg:col-span-6 space-y-6 lg:sticky lg:top-6">
              <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden flex flex-col min-h-[550px]">
                <CardHeader className="p-5 pb-3 border-b border-border/60 bg-muted/20 flex flex-row items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                      <Globe className="h-4 w-4 text-primary" />
                      Server Response
                    </CardTitle>
                    {responseStatus !== null && (
                      <Badge 
                        variant="outline" 
                        className={cn(
                          "text-[10px] font-bold font-mono rounded-full",
                          responseStatus >= 200 && responseStatus < 300
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                            : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                        )}
                      >
                        {responseStatus}
                      </Badge>
                    )}
                    {responseTime !== null && (
                      <Badge variant="outline" className="text-[10px] font-mono text-muted-foreground rounded-full">
                        <Clock className="w-2.5 h-2.5 mr-1" />
                        {responseTime}ms
                      </Badge>
                    )}
                  </div>

                  {response && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleCopyResponse}
                      className="h-8 rounded-xl text-xs font-bold text-muted-foreground hover:text-foreground"
                    >
                      {copiedResponse ? <Check className="w-3.5 h-3.5 mr-1 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                      {copiedResponse ? "Tersalin" : "Salin JSON"}
                    </Button>
                  )}
                </CardHeader>

                <CardContent className="p-0 flex-1 relative bg-background/50 flex flex-col">
                  {loading && (
                    <div className="absolute inset-0 bg-background/60 backdrop-blur-xs flex flex-col items-center justify-center z-10">
                      <Loader2 className="h-8 w-8 animate-spin text-primary mb-2" />
                      <p className="text-xs font-bold text-muted-foreground">Memuat Respon Server...</p>
                    </div>
                  )}

                  {response ? (
                    <div className="p-4 flex-1 overflow-auto max-h-[700px]">
                      <JsonViewer 
                        data={response} 
                        className="bg-transparent border-none p-0 text-xs font-mono" 
                      />
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center py-24 text-center px-4 text-muted-foreground">
                      <Globe className="h-10 w-10 mb-3 opacity-20 text-primary" />
                      <p className="text-xs font-bold text-foreground">Belum ada request yang dikirim</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5 max-w-xs">
                        Klik <strong>Kirim Request</strong> untuk melihat respon server.
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* cURL Snippet Card */}
              <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
                <CardHeader className="p-4 pb-2 border-b border-border/60 bg-muted/20 flex flex-row items-center justify-between">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Code2 className="w-3.5 h-3.5 text-primary" /> cURL Command
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      copyToClipboard(generateCurlSnippet())
                      setCopiedSnippet(true)
                      setTimeout(() => setCopiedSnippet(false), 2000)
                      toast({ title: "cURL Tersalin!" })
                    }}
                    className="h-7 text-[11px] font-bold rounded-lg text-primary hover:bg-primary/10"
                  >
                    {copiedSnippet ? <Check className="w-3 h-3 mr-1" /> : <Copy className="w-3 h-3 mr-1" />}
                    Salin cURL
                  </Button>
                </CardHeader>
                {/* eslint-disable-next-line no-restricted-syntax -- deliberate always-dark code snippet viewer. */}
                <CardContent className="p-3 bg-neutral-950 text-neutral-100 rounded-b-2xl overflow-x-auto font-mono text-[11px]">
                  <pre className="whitespace-pre-wrap">{generateCurlSnippet()}</pre>
                </CardContent>
              </Card>

            </div>

          </div>
        </TabsContent>

        <TabsContent value="graphql" className="space-y-6">
          <GraphQLTab tenantSlug={tenantSlug} selectedToken={selectedToken} />
        </TabsContent>

        <TabsContent value="swagger" className="space-y-6">
          <SwaggerTab tenantSlug={tenantSlug} />
        </TabsContent>

        <TabsContent value="sdk" className="space-y-6">
          <SdkTab tenantSlug={tenantSlug} />
        </TabsContent>
      </Tabs>

    </div>
  </div>
</div>
  )
}
