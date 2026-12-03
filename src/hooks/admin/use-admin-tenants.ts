import { useState, useEffect, useCallback } from "react"
import { useToast } from "@/hooks/use-toast"

export interface Tenant {
  id: string
  name: string
  slug: string
  status: string
  plan: string
  databaseUrl: string | null
  hasDedicatedDb?: boolean
  description: string | null
  createdAt: string
  _count: {
    members: number
    contentTypes?: number
    contentEntries?: number
    contentTypeAssignments: number
    singleTypeAssignments: number
    componentAssignments: number
    media: number
    apiTokens: number
  }
  members: {
    role: string
    user: { id: string; name: string; email: string }
  }[]
  subscriptions: {
    id: string
    plan: string
    status: string
    currentPeriodEnd: string | null
  }[]
}

export function useAdminTenants() {
  const { toast } = useToast()
  const [tenants, setTenants] = useState<Tenant[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [statusFilter, setStatusFilterState] = useState("all")
  const [planFilter, setPlanFilterState] = useState("all")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSizeState] = useState(10)
  const [totalPages, setTotalPages] = useState(1)
  const [totalTenants, setTotalTenants] = useState(0)
  const [sort, setSortState] = useState("createdAt:desc")

  const setPageSize = useCallback((size: number) => {
    setPageSizeState(size)
    setPage(1)
  }, [])

  const setStatusFilter = useCallback((status: string) => {
    setStatusFilterState(status)
    setPage(1)
  }, [])

  const setPlanFilter = useCallback((plan: string) => {
    setPlanFilterState(plan)
    setPage(1)
  }, [])

  const setSort = useCallback((nextSort: string) => {
    setSortState(nextSort)
    setPage(1)
  }, [])

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchQuery)
      setPage(1)
    }, 300)
    return () => clearTimeout(handler)
  }, [searchQuery])

  const fetchTenants = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        search: debouncedSearch,
        sort,
      })
      if (statusFilter !== "all") params.set("status", statusFilter)
      if (planFilter !== "all") params.set("plan", planFilter)

      const res = await fetch(`/api/admin/tenants?${params.toString()}`)
      const data = await res.json().catch(() => null)
      if (res.ok && data) {
        setTenants(data.tenants || [])
        setTotalPages(data.totalPages || 1)
        setTotalTenants(data.total || 0)
      } else {
        const msg =
          res.status === 403
            ? "Akses ditolak. Halaman ini khusus Super Admin."
            : data?.error || "Gagal memuat data workspace."
        setError(msg)
        setTenants([])
        toast({ variant: "destructive", title: "Gagal Memuat Workspace", description: msg })
      }
    } catch (err) {
      console.error("Failed to fetch tenants:", err)
      setError("Gagal menghubungi server.")
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal memuat data workspace." })
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, debouncedSearch, statusFilter, planFilter, sort, toast])

  useEffect(() => {
    fetchTenants()
  }, [fetchTenants])

  return {
    tenants,
    loading,
    error,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    planFilter,
    setPlanFilter,
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    totalTenants,
    sort,
    setSort,
    refetch: fetchTenants,
  }
}
