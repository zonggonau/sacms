import { Tenant } from "@/hooks/admin/use-admin-tenants"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Card } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Ban,
  CheckCircle,
  Database,
  Edit,
  FileText,
  ImageIcon,
  Key,
  MoreVertical,
  Server,
  Shield,
  Sliders,
  Trash2,
  Users,
} from "lucide-react"
import { SYSTEM_TENANT_SLUG } from "@/lib/constants"
import { cn } from "@/lib/utils"

interface TenantTableProps {
  tenants: Tenant[]
  loading: boolean
  onEdit: (tenant: Tenant) => void
  onDelete: (tenant: Tenant) => void
  onOverride: (tenant: Tenant) => void
  onStatusChange: (id: string, status: string) => void
}

export function TenantTable({ tenants, loading, onEdit, onDelete, onOverride, onStatusChange }: TenantTableProps) {
  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
      </div>
    )
  }

  if (tenants.length === 0) {
    return (
      <Card className="flex flex-col items-center justify-center h-64 border border-dashed bg-card">
        <div className="h-12 w-12 rounded-xl bg-muted flex items-center justify-center mb-3 border border-border">
          <Database className="h-6 w-6 text-muted-foreground" />
        </div>
        <h3 className="text-sm font-semibold text-foreground">Tidak Ada Workspace</h3>
        <p className="text-xs text-muted-foreground mt-0.5">Sesuaikan filter pencarian atau tambahkan workspace baru.</p>
      </Card>
    )
  }

  return (
    <Card className="overflow-hidden py-0">
      <Table>
        <TableHeader className="bg-muted/40">
          <TableRow>
            <TableHead className="pl-5 text-xs uppercase">Workspace &amp; Owner</TableHead>
            <TableHead className="text-xs uppercase">Status &amp; Paket</TableHead>
            <TableHead className="text-xs uppercase">Statistik Entitas</TableHead>
            <TableHead className="hidden md:table-cell text-xs uppercase">Anggota</TableHead>
            <TableHead className="text-right text-xs uppercase pr-5">Aksi</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tenants.map((tenant) => {
            const isGlobal =
              tenant.slug === SYSTEM_TENANT_SLUG ||
              tenant.slug === "sacms" ||
              tenant.id === "sacms-global" ||
              tenant.name.toLowerCase() === "sacms global"
            const owner = tenant.members?.[0]?.user
            const contentTypeCount =
              tenant._count.contentTypes ??
              tenant._count.contentTypeAssignments + tenant._count.componentAssignments
            const entryCount = tenant._count.contentEntries ?? tenant._count.singleTypeAssignments

            return (
              <TableRow key={tenant.id}>
                <TableCell className="pl-5 py-3.5">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                      <span className="font-bold text-xs text-primary">
                        {tenant.name.substring(0, 2).toUpperCase()}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-xs text-foreground truncate">{tenant.name}</span>
                        {(tenant.hasDedicatedDb || tenant.databaseUrl) && (
                          <Badge variant="orange" className="text-[9px] gap-1 px-1.5 py-0">
                            <Server className="h-2.5 w-2.5" /> BYODB
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground font-mono mt-0.5 truncate">
                        /{tenant.slug}
                        {owner?.email ? ` · ${owner.email}` : ""}
                      </div>
                    </div>
                  </div>
                </TableCell>

                <TableCell>
                  <div className="flex flex-wrap gap-1 items-center">
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px] font-semibold",
                        tenant.status === "active"
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                          : tenant.status === "suspended"
                            ? "bg-destructive/10 text-destructive border-destructive/20"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      {tenant.status === "active"
                        ? "Aktif"
                        : tenant.status === "suspended"
                          ? "Ditangguhkan"
                          : tenant.status}
                    </Badge>
                    <Badge variant="secondary" className="capitalize text-[10px] font-semibold">
                      {tenant.plan}
                    </Badge>
                  </div>
                </TableCell>

                <TableCell>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted-foreground max-w-[220px] font-mono">
                    <div className="flex items-center gap-1" title="Content Types">
                      <Database className="h-3 w-3 text-primary" /> {contentTypeCount} Tipe
                    </div>
                    <div className="flex items-center gap-1" title="Entri Konten">
                      <FileText className="h-3 w-3 text-primary" /> {entryCount} Entri
                    </div>
                    <div className="flex items-center gap-1" title="Media Files">
                      <ImageIcon className="h-3 w-3 text-primary" /> {tenant._count.media} Media
                    </div>
                    <div className="flex items-center gap-1" title="API Tokens">
                      <Key className="h-3 w-3 text-primary" /> {tenant._count.apiTokens} API
                    </div>
                  </div>
                </TableCell>

                <TableCell className="hidden md:table-cell">
                  <div className="flex items-center gap-1.5 text-xs text-foreground font-semibold">
                    <Users className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>{tenant._count.members}</span>
                  </div>
                </TableCell>

                <TableCell className="text-right pr-5">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8">
                        <MoreVertical className="h-3.5 w-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      <DropdownMenuItem
                        onClick={() => window.open(`/dashboard/${tenant.slug}`, "_blank", "noopener,noreferrer")}
                        className="cursor-pointer text-xs"
                      >
                        <Shield className="h-3.5 w-3.5 mr-2 text-primary" /> Buka Dashboard
                      </DropdownMenuItem>

                      <DropdownMenuSeparator />

                      <DropdownMenuItem
                        onClick={() => !isGlobal && onEdit(tenant)}
                        disabled={isGlobal}
                        title={isGlobal ? "Workspace sistem global tidak boleh diubah dari sini" : undefined}
                        className="cursor-pointer text-xs"
                      >
                        <Edit className="h-3.5 w-3.5 mr-2" /> Ubah Rincian
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => onOverride(tenant)} className="cursor-pointer text-xs">
                        <Sliders className="h-3.5 w-3.5 mr-2" /> Kustomisasi Kuota
                      </DropdownMenuItem>

                      <DropdownMenuSeparator />

                      {tenant.status === "active" ? (
                        <DropdownMenuItem
                          onClick={() => !isGlobal && onStatusChange(tenant.id, "suspended")}
                          disabled={isGlobal}
                          title={isGlobal ? "Workspace sistem global tidak boleh ditangguhkan" : undefined}
                          className="text-amber-600 dark:text-amber-400 focus:text-amber-600 cursor-pointer text-xs"
                        >
                          <Ban className="h-3.5 w-3.5 mr-2" /> Tangguhkan Workspace
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem
                          onClick={() => onStatusChange(tenant.id, "active")}
                          className="text-emerald-600 dark:text-emerald-400 focus:text-emerald-600 cursor-pointer text-xs"
                        >
                          <CheckCircle className="h-3.5 w-3.5 mr-2" /> Aktifkan Workspace
                        </DropdownMenuItem>
                      )}

                      <DropdownMenuItem
                        onClick={() => onDelete(tenant)}
                        title={
                          isGlobal
                            ? "Konten situs utama akan dipindahkan otomatis sebelum workspace ini dihapus"
                            : undefined
                        }
                        className="text-destructive focus:text-destructive cursor-pointer text-xs"
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-2" /> Hapus Workspace
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </Card>
  )
}
