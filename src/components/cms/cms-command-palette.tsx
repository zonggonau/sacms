"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import {
  LayoutDashboard,
  ImageIcon,
  Database,
  FileText,
  Plus,
  Layers,
  Bot,
} from "lucide-react"
import type { SidebarContentType } from "./cms-sidebar-group-node"

interface CmsCommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  tenantSlug: string
  contentTypes: SidebarContentType[]
  singleTypes: { id: string; name: string; slug: string }[]
  canManageSchema: boolean
  canCreateContent?: boolean
}

export function CmsCommandPalette({
  open,
  onOpenChange,
  tenantSlug,
  contentTypes,
  singleTypes,
  canManageSchema,
  canCreateContent = true,
}: CmsCommandPaletteProps) {
  const router = useRouter()

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    document.addEventListener("keydown", down)
    return () => document.removeEventListener("keydown", down)
  }, [open, onOpenChange])

  const go = (url: string) => {
    onOpenChange(false)
    router.push(url)
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Navigasi Cepat CMS Studio"
      description="Cari koleksi konten, halaman statis, atau aksi cepat"
    >
      <CommandInput placeholder="Cari koleksi, halaman statis, atau aksi cepat..." />
      <CommandList>
        <CommandEmpty>Tidak ada hasil ditemukan.</CommandEmpty>

        <CommandGroup heading="Menu Utama">
          <CommandItem onSelect={() => go(`/dashboard/${tenantSlug}/cms`)}>
            <LayoutDashboard className="mr-2 h-4 w-4 text-primary" />
            <span>Dashboard CMS Studio</span>
          </CommandItem>
          <CommandItem onSelect={() => go(`/dashboard/${tenantSlug}/cms/media`)}>
            <ImageIcon className="mr-2 h-4 w-4 text-primary" />
            <span>Media Library</span>
          </CommandItem>
          {canManageSchema && (
            <CommandItem onSelect={() => go(`/dashboard/${tenantSlug}/developer/schema`)}>
              <Bot className="mr-2 h-4 w-4 text-primary" />
              <span>AI Schema Generator</span>
            </CommandItem>
          )}
        </CommandGroup>

        {contentTypes.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Koleksi Konten">
              {contentTypes.map((ct) => (
                <CommandItem
                  key={ct.id}
                  value={`${ct.name} ${ct.slug}`}
                  onSelect={() => go(`/dashboard/${tenantSlug}/cms/content/${ct.slug}`)}
                >
                  <Database className="mr-2 h-4 w-4 text-muted-foreground" />
                  <span className="flex-1 truncate">{ct.name}</span>
                  <span className="text-[10px] font-mono text-muted-foreground">{ct.slug}</span>
                </CommandItem>
              ))}
            </CommandGroup>

            {canCreateContent && (
              <>
                <CommandSeparator />
                <CommandGroup heading="Buat Entri Baru">
                  {contentTypes.map((ct) => (
                    <CommandItem
                      key={`new-${ct.id}`}
                      value={`buat tambah baru ${ct.name} ${ct.slug}`}
                      onSelect={() => go(`/dashboard/${tenantSlug}/cms/content/${ct.slug}/new`)}
                    >
                      <Plus className="mr-2 h-4 w-4 text-emerald-500" />
                      <span>Buat {ct.name} Baru</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </>
        )}

        {canManageSchema && singleTypes.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Halaman Statis (Single Types)">
              <CommandItem onSelect={() => go(`/dashboard/${tenantSlug}/cms/single-types`)}>
                <Layers className="mr-2 h-4 w-4 text-muted-foreground" />
                <span>Semua Halaman Statis</span>
              </CommandItem>
              {singleTypes.map((st) => (
                <CommandItem
                  key={st.id}
                  value={`halaman ${st.name} ${st.slug}`}
                  onSelect={() => go(`/dashboard/${tenantSlug}/cms/single-types/${st.slug}`)}
                >
                  <FileText className="mr-2 h-4 w-4 text-muted-foreground" />
                  <span className="flex-1 truncate">{st.name}</span>
                  <span className="text-[10px] font-mono text-muted-foreground">{st.slug}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  )
}
