"use client"

import Link from "next/link"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
import {
  LayoutDashboard,
  ImageIcon,
  Moon,
  Sun,
  LogOut,
  Layers,
  FileText,
  ArrowRight,
  Plus,
  Settings,
  Bot,
  Search,
  Building2,
  ChevronsUpDown,
  Check,
} from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useTheme } from "next-themes"
import { useState, useEffect } from "react"
import { signOut, useSession } from "next-auth/react"
import { usePathname, useRouter } from "next/navigation"
import { NestedSidebarHeader } from "@/components/dashboard/nested-sidebar-header"
import { MobilePortalMenu } from "@/components/dashboard/mobile-portal-menu"
import { ProfileModal } from "@/components/dashboard/profile-modal"
import { buildGroupTree, pruneEmptyGroups, type FlatContentTypeGroup } from "@/lib/content-type-groups"
import { GroupNode, ContentTypeRow, isPathActive, type SidebarContentType } from "@/components/cms/cms-sidebar-group-node"
import { CmsCommandPalette } from "@/components/cms/cms-command-palette"
import { isWorkspaceAdmin, roleHasPermission, PERMISSIONS } from "@/lib/rbac/staff"

interface CMSSidebarProps {
  tenantId: string
  contentTypes?: SidebarContentType[]
  contentTypeGroups?: FlatContentTypeGroup[]
  singleTypes?: { id: string; name: string; slug: string }[]
  user?: { name?: string | null; email?: string | null; image?: string | null }
  userRole?: string
}

export function CMSSidebar({
  tenantId,
  contentTypes = [],
  contentTypeGroups = [],
  singleTypes = [],
  user,
  userRole,
}: CMSSidebarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const { data: sessionData } = useSession()
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const [isProfileOpen, setIsProfileOpen] = useState(false)
  const [isCommandOpen, setIsCommandOpen] = useState(false)

  const liveUser = {
    name: sessionData?.user?.name ?? user?.name,
    email: sessionData?.user?.email ?? user?.email,
    image: sessionData?.user?.image ?? user?.image,
  }
  const userTenants = sessionData?.user?.tenants ?? []
  const currentTenant = userTenants.find((t) => t.slug === tenantId || t.id === tenantId)

  const href = (path: string) => `/dashboard/${tenantId}/cms${path}`
  const canGoBack = isWorkspaceAdmin(userRole ?? "")
  const canCreateContent = roleHasPermission(userRole ?? "", PERMISSIONS.CONTENT_CREATE)

  const validGroupIds = new Set(contentTypeGroups.map((g) => g.id))
  const ungroupedContentTypes = contentTypes.filter((ct) => !ct.groupId || !validGroupIds.has(ct.groupId))
  const contentTypesByGroup = new Map<string, SidebarContentType[]>()
  for (const ct of contentTypes) {
    if (!ct.groupId || !validGroupIds.has(ct.groupId)) continue
    const list = contentTypesByGroup.get(ct.groupId) || []
    list.push(ct)
    contentTypesByGroup.set(ct.groupId, list)
  }
  const groupTree = pruneEmptyGroups(
    buildGroupTree(contentTypeGroups),
    (groupId) => (contentTypesByGroup.get(groupId)?.length || 0) > 0,
  )

  useEffect(() => {
    setMounted(true)
  }, [])

  const handleSignOut = async () => {
    await signOut({ callbackUrl: "/" })
  }

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-card border-r border-border shadow-none">
      {/* CMS Header */}
      <NestedSidebarHeader tenantId={tenantId} logoHref={href("")} showBackBtn={canGoBack} portalBadge="Studio" />

      {/* Compact Workspace Switcher for multi-workspace non-admin staff */}
      {!canGoBack && userTenants.length > 1 && (
        <div className="px-3 pt-2.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Pindah workspace"
                className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border border-border/80 bg-muted/20 hover:bg-muted/50 text-xs text-foreground transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Building2 className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span className="truncate font-semibold">{currentTenant?.name || tenantId}</span>
                </span>
                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56 rounded-xl border-border bg-card shadow-lg">
              <DropdownMenuLabel className="text-[10px] uppercase font-bold text-muted-foreground">
                Pindah Workspace
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {userTenants.map((t) => {
                const isCurrent = t.slug === tenantId || t.id === tenantId
                return (
                  <DropdownMenuItem
                    key={t.id}
                    onClick={() => router.push(`/dashboard/${t.slug || t.id}/cms`)}
                    className="text-xs font-medium rounded-lg cursor-pointer flex items-center justify-between gap-2"
                  >
                    <span className="truncate">{t.name}</span>
                    {isCurrent && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {/* Quick Jump Command Palette Trigger */}
      <div className="px-3 pt-3 pb-1">
        <button
          type="button"
          onClick={() => setIsCommandOpen(true)}
          className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border border-border/80 bg-muted/30 hover:bg-muted/60 text-xs text-muted-foreground transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Cari cepat...</span>
          </span>
          <kbd className="text-[10px] font-mono bg-background border border-border/80 px-1.5 py-0.5 rounded text-muted-foreground shrink-0">
            Ctrl K
          </kbd>
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto py-3">
        <div className="px-3 space-y-6">
          {/* General */}
          <div className="space-y-1">
            <p className="px-3 mb-1.5 text-[10px] font-black tracking-widest text-muted-foreground/60 uppercase">Menu Utama</p>
            <Link href={href("")}>
              <div className={cn(
                "flex items-center gap-2.5 px-3 py-2 text-xs font-semibold transition-all rounded-xl",
                pathname === href("")
                  ? "bg-primary text-primary-foreground font-bold shadow-xs"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
              )}>
                <LayoutDashboard className={cn("h-4 w-4 shrink-0 transition-transform", pathname === href("") ? "text-primary-foreground" : "text-muted-foreground")} />
                <span>Dashboard</span>
              </div>
            </Link>
            <Link href={href("/media")}>
              <div className={cn(
                "flex items-center gap-2.5 px-3 py-2 text-xs font-semibold transition-all rounded-xl",
                isPathActive(pathname, href("/media"))
                  ? "bg-primary text-primary-foreground font-bold shadow-xs"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
              )}>
                <ImageIcon className={cn("h-4 w-4 shrink-0 transition-transform", isPathActive(pathname, href("/media")) ? "text-primary-foreground" : "text-muted-foreground")} />
                <span>Media Library</span>
              </div>
            </Link>
          </div>

          {/* Collections */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-3 mb-1.5">
              <p className="text-[10px] font-black tracking-widest text-muted-foreground/60 uppercase">Koleksi Konten</p>
              {canGoBack && (
                <Link
                  href={`/dashboard/${tenantId}/developer/content-types/new`}
                  title="Tambah Skema Koleksi Baru"
                  aria-label="Tambah Skema Koleksi Baru"
                  className="text-muted-foreground hover:text-primary transition-colors p-0.5 rounded"
                >
                  <Plus className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
            {contentTypes.length === 0 && groupTree.length === 0 ? (
              <p className="px-3 text-xs text-muted-foreground/60 italic">Belum ada skema</p>
            ) : (
              <div className="space-y-1">
                {ungroupedContentTypes.map((ct) => (
                  <ContentTypeRow key={ct.id} ct={ct} tenantId={tenantId} pathname={pathname} canGoBack={canGoBack} href={href} />
                ))}
                {groupTree.map((group) => (
                  <GroupNode
                    key={group.id}
                    group={group}
                    contentTypesByGroup={contentTypesByGroup}
                    tenantId={tenantId}
                    pathname={pathname}
                    canGoBack={canGoBack}
                    href={href}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Single Pages — workspace owner/admin only */}
          {canGoBack && (
            <div className="space-y-1">
              <div className="flex items-center justify-between px-3 mb-1.5">
                <p className="text-[10px] font-black tracking-widest text-muted-foreground/60 uppercase">Halaman Statis</p>
                <Link
                  href={`/dashboard/${tenantId}/developer/single-types/new`}
                  title="Tambah Single Type Baru"
                  aria-label="Tambah Single Type Baru"
                  className="text-muted-foreground hover:text-primary transition-colors p-0.5 rounded"
                >
                  <Plus className="h-3.5 w-3.5" />
                </Link>
              </div>

              <Link href={href("/single-types")}>
                <div className={cn(
                  "flex items-center gap-2.5 px-3 py-2 text-xs font-semibold transition-all rounded-xl group",
                  pathname === href("/single-types")
                    ? "bg-primary text-primary-foreground font-bold shadow-xs"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                )}>
                  <Layers className={cn("h-4 w-4 shrink-0", pathname === href("/single-types") ? "text-primary-foreground" : "text-muted-foreground group-hover:text-foreground")} />
                  <span className="truncate flex-1">Semua Halaman</span>
                </div>
              </Link>

              {singleTypes.length > 0 && (
                <div className="space-y-1">
                  {singleTypes.map((st) => {
                    const active = isPathActive(pathname, href(`/single-types/${st.slug}`))
                    return (
                      <div key={st.id} className="relative group ml-3">
                        <Link href={href(`/single-types/${st.slug}`)}>
                          <div className={cn(
                            "flex items-center gap-2.5 px-3 py-1.5 text-xs transition-all rounded-lg",
                            active
                              ? "bg-muted text-foreground font-bold"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                          )}>
                            <FileText className={cn("h-3.5 w-3.5 shrink-0", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} />
                            <span className="truncate flex-1 pr-6">{st.name}</span>
                          </div>
                        </Link>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Link
                              href={`/dashboard/${tenantId}/developer/single-types/${st.slug}/edit`}
                              aria-label={`Edit Skema ${st.name}`}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md transition-all opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-primary hover:bg-muted"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Settings className="h-3 w-3" />
                            </Link>
                          </TooltipTrigger>
                          <TooltipContent>{`Edit Skema ${st.name}`}</TooltipContent>
                        </Tooltip>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Direct Quick Jump to AI Schema Generator */}
      {canGoBack && (
        <div className="px-3 pt-2 pb-1 border-t border-border/80 bg-muted/20">
          <Link href={`/dashboard/${tenantId}/developer/schema`}>
            <div className="flex items-center gap-2.5 rounded-lg p-2.5 text-xs font-semibold transition-all bg-primary/10 text-primary hover:bg-primary/15 border border-primary/25 group shadow-xs">
              <Bot className="h-4 w-4 text-primary shrink-0 group-hover:scale-110 transition-transform" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">AI Schema Generator</span>
                  <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform text-primary" />
                </div>
                <p className="text-[10px] text-muted-foreground font-normal truncate mt-0.5">Build website &amp; kelola skema</p>
              </div>
            </div>
          </Link>
        </div>
      )}

      {/* Footer User Info */}
      <div className="border-t p-3 space-y-2 bg-card">
        <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-muted/40 border border-border/60">
          <button
            type="button"
            onClick={() => setIsProfileOpen(true)}
            className="flex items-center gap-2.5 flex-1 min-w-0 hover:opacity-80 transition-opacity text-left cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg overflow-hidden bg-gradient-to-br from-primary/80 to-primary flex items-center justify-center text-primary-foreground text-xs font-black shrink-0 shadow-xs">
              {liveUser.image ? (
                <img src={liveUser.image} alt={liveUser.name || "Avatar"} className="w-full h-full object-cover" />
              ) : (
                liveUser.name?.[0]?.toUpperCase() ?? "E"
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-foreground truncate leading-none mb-1">{liveUser.name || "User Profile"}</p>
              <Badge variant="outline" className="text-[9px] h-4 px-1.5 rounded-full font-bold bg-primary/10 border-primary/20 text-primary uppercase">{userRole || "EDITOR"}</Badge>
            </div>
          </button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={resolvedTheme === "dark" ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
            className="h-7 w-7 rounded-lg shrink-0 hover:bg-muted text-muted-foreground hover:text-foreground"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          >
            {mounted ? (
              resolvedTheme === "dark" ? <Sun className="h-3.5 w-3.5 text-amber-500" /> : <Moon className="h-3.5 w-3.5 text-primary" />
            ) : (
              <div className="h-3.5 w-3.5" />
            )}
          </Button>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start gap-2.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 h-8 text-xs font-semibold rounded-xl transition-all"
          onClick={handleSignOut}
        >
          <LogOut className="h-3.5 w-3.5 text-destructive" />
          <span>Keluar</span>
        </Button>
      </div>
    </div>
  )

  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/95 px-3 backdrop-blur md:hidden">
        <div className="flex items-center gap-2 min-w-0">
          <MobilePortalMenu portal="CMS Studio" className="h-9 w-9 bg-background shadow-2xs">
            {renderSidebarContent()}
          </MobilePortalMenu>
          <span className="text-xs font-bold text-foreground truncate">
            {currentTenant?.name || "CMS Studio"}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setIsCommandOpen(true)}
          className="h-8 gap-1.5 rounded-xl px-2.5 text-xs text-muted-foreground"
          aria-label="Buka pencarian cepat"
        >
          <Search className="h-3.5 w-3.5" />
          <span>Cari</span>
        </Button>
      </header>

      <aside className="hidden md:block w-64 shrink-0 h-full">
        {renderSidebarContent()}
      </aside>

      <ProfileModal
        open={isProfileOpen}
        onOpenChange={setIsProfileOpen}
        userRole={userRole}
      />

      <CmsCommandPalette
        open={isCommandOpen}
        onOpenChange={setIsCommandOpen}
        tenantSlug={tenantId}
        contentTypes={contentTypes}
        singleTypes={singleTypes}
        canManageSchema={canGoBack}
        canCreateContent={canCreateContent}
      />
    </>
  )
}
