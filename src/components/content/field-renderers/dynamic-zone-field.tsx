"use client"

import { useState, useEffect, useMemo } from "react"
import { Button } from "@/components/ui/button"
import { Plus, Trash2, Loader2, ListPlus, ArrowUp, ArrowDown, ChevronDown, ChevronUp } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ComponentField, type ComponentDefinition } from "./component-field"
import { Label } from "@/components/ui/label"
import { extractEntryLabel } from "@/lib/relation-labels"

interface DynamicZoneFieldProps {
  tenantSlug: string
  value: any[]
  onChange: (val: any[]) => void
  label: React.ReactNode
  required?: boolean
  disabled?: boolean
  allowedComponents?: string[]
  allowAi?: boolean
}

function getBlockPreview(item: unknown): string {
  if (!item || typeof item !== "object" || Array.isArray(item)) return ""
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
    if (k === "_uid" || k === "__component" || k === "id") continue
    clean[k] = v
  }
  if (Object.keys(clean).length === 0) return ""
  const extracted = extractEntryLabel(clean, "")
  return extracted && extracted !== "Tanpa Judul" ? extracted : ""
}

export function DynamicZoneField({
  tenantSlug,
  value,
  onChange,
  label,
  required = false,
  disabled = false,
  allowedComponents,
  allowAi,
}: DynamicZoneFieldProps) {
  const [components, setComponents] = useState<ComponentDefinition[]>([])
  const [loading, setLoading] = useState(true)
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(new Set())

  const toggleCollapse = (key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // Stabilize allowedComponents dependency so inline arrays never cause refetch loops
  const allowedKey = useMemo(
    () => (Array.isArray(allowedComponents) ? [...allowedComponents].sort().join(",") : ""),
    [allowedComponents],
  )

  useEffect(() => {
    let active = true
    async function fetchComponents() {
      try {
        const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/components`)
        if (res.ok && active) {
          let data: ComponentDefinition[] = await res.json()
          const allowed = allowedKey ? allowedKey.split(",") : []
          if (allowed.length > 0) {
            data = data.filter((c) => allowed.includes(c.slug))
          }
          setComponents(data)
        }
      } catch (err) {
        console.error("Failed to fetch components:", err)
      } finally {
        if (active) setLoading(false)
      }
    }
    fetchComponents()
    return () => {
      active = false
    }
  }, [tenantSlug, allowedKey])

  const items = Array.isArray(value) ? value : []

  const handleAddComponent = (componentSlug: string) => {
    if (disabled) return
    const newItem = {
      __component: componentSlug,
      _uid: `${componentSlug}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    }
    onChange([...items, newItem])
  }

  const handleRemoveComponent = (index: number) => {
    if (disabled) return
    const newItems = [...items]
    newItems.splice(index, 1)
    onChange(newItems)
  }

  const handleMoveComponent = (index: number, direction: -1 | 1) => {
    if (disabled) return
    const target = index + direction
    if (target < 0 || target >= items.length) return
    const newItems = [...items]
    const [moved] = newItems.splice(index, 1)
    newItems.splice(target, 0, moved)
    onChange(newItems)
  }

  const handleItemChange = (index: number, newValue: any) => {
    const newItems = [...items]
    newItems[index] = {
      ...newValue,
      __component: items[index].__component,
      ...(items[index]._uid ? { _uid: items[index]._uid } : {}),
    }
    onChange(newItems)
  }

  if (loading) {
    return (
      <div className="border border-border/70 rounded-xl p-4 flex items-center justify-center">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground mr-2" />
        <span className="text-xs text-muted-foreground">Memuat daftar blok konten...</span>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {label && (
        typeof label === "string" ? (
          <Label className="text-xs font-bold text-foreground">
            {label} {required && <span className="text-destructive">*</span>}
          </Label>
        ) : (
          label
        )
      )}

      <div className="space-y-3">
        {items.length === 0 ? (
          <div className="border border-dashed border-border rounded-2xl p-6 flex flex-col items-center justify-center text-center bg-muted/10">
            <ListPlus className="h-7 w-7 text-muted-foreground/50 mb-2.5" />
            <h3 className="text-xs font-bold text-foreground">Belum ada blok konten</h3>
            <p className="text-[11px] text-muted-foreground mt-1 mb-3.5">
              Tambahkan blok untuk menyusun bagian ini.
            </p>
            {!disabled && (
              components.length === 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleAddComponent(components[0].slug)}
                  className="rounded-xl h-8 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Tambah {components[0].name}
                </Button>
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" size="sm" className="rounded-xl h-8 text-xs font-semibold cursor-pointer">
                      <Plus className="h-3.5 w-3.5 mr-1" />
                      Tambah Blok Konten
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="center" className="w-56 max-h-72 overflow-y-auto rounded-xl">
                    {components.length === 0 ? (
                      <div className="p-2 text-xs text-muted-foreground text-center">Komponen tidak tersedia</div>
                    ) : (
                      components.map((comp) => (
                        <DropdownMenuItem
                          key={comp.id}
                          onClick={() => handleAddComponent(comp.slug)}
                          className="cursor-pointer rounded-lg text-xs font-medium"
                        >
                          {comp.name}
                        </DropdownMenuItem>
                      ))
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item, index) => {
              const compDef = components.find((c) => c.slug === item.__component)
              const compName = compDef ? compDef.name : item.__component
              const itemKey = item._uid || item.id || `${item.__component}-${index}`
              const isCollapsed = collapsedKeys.has(itemKey)
              const preview = getBlockPreview(item)

              return (
                <div key={itemKey} className="flex gap-2 items-start relative group">
                  {!disabled && (
                    <div className="mt-2.5 flex flex-col gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Pindah ke atas"
                        disabled={index === 0}
                        onClick={() => handleMoveComponent(index, -1)}
                        className="h-6 w-6 text-muted-foreground hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Pindah ke bawah"
                        disabled={index === items.length - 1}
                        onClick={() => handleMoveComponent(index, 1)}
                        className="h-6 w-6 text-muted-foreground hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                  <div className="flex-1 border border-border/80 rounded-2xl overflow-hidden bg-card shadow-xs">
                    <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-muted/25 border-b border-border/60">
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleCollapse(itemKey)}
                        className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <span className="text-xs font-bold text-primary shrink-0">
                          {compName}
                        </span>
                        <span className="text-[11px] text-muted-foreground font-mono shrink-0">#{index + 1}</span>
                        {preview && (
                          <span className="text-xs text-muted-foreground truncate">
                            — {preview}
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={isCollapsed ? `Buka blok ${compName}` : `Lipat blok ${compName}`}
                          onClick={() => toggleCollapse(itemKey)}
                          className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {isCollapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                        </Button>
                        {!disabled && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Hapus blok ${compName}`}
                            className="h-7 w-7 rounded-lg text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                            onClick={() => handleRemoveComponent(index)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                    {!isCollapsed && (
                      <div className="p-4">
                        <ComponentField
                          tenantSlug={tenantSlug}
                          componentSlug={item.__component}
                          prefetchedDefinition={compDef?.fields ? compDef : undefined}
                          allowAi={allowAi}
                          disabled={disabled}
                          embedded
                          value={item}
                          onChange={(v) => handleItemChange(index, v)}
                          label={null}
                          repeatable={false}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )
            })}

            {!disabled && (
              <div className="flex justify-center pt-1">
                {components.length === 1 ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleAddComponent(components[0].slug)}
                    className="w-full border-dashed border-border/80 bg-muted/10 hover:bg-muted/30 rounded-xl h-10 cursor-pointer text-xs font-semibold text-muted-foreground hover:text-foreground"
                  >
                    <Plus className="h-4 w-4 mr-1.5" />
                    Tambah {components[0].name}
                  </Button>
                ) : (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" className="w-full border-dashed border-border/80 bg-muted/10 hover:bg-muted/30 rounded-xl h-10 cursor-pointer text-xs font-semibold text-muted-foreground hover:text-foreground">
                        <Plus className="h-4 w-4 mr-1.5" />
                        Tambah Blok Konten
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="center" className="w-64 max-h-72 overflow-y-auto rounded-xl">
                      {components.length === 0 ? (
                        <div className="p-2 text-xs text-muted-foreground text-center">Komponen tidak tersedia</div>
                      ) : (
                        components.map((comp) => (
                          <DropdownMenuItem
                            key={comp.id}
                            onClick={() => handleAddComponent(comp.slug)}
                            className="cursor-pointer rounded-lg text-xs font-medium"
                          >
                            {comp.name}
                          </DropdownMenuItem>
                        ))
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
