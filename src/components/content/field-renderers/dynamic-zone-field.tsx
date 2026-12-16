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

interface DynamicZoneFieldProps {
  tenantSlug: string
  value: any[]
  onChange: (val: any[]) => void
  label: React.ReactNode
  allowedComponents?: string[]
  allowAi?: boolean
}

export function DynamicZoneField({
  tenantSlug,
  value,
  onChange,
  label,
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
    const newItem = {
      __component: componentSlug,
      _uid: `${componentSlug}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    }
    onChange([...items, newItem])
  }

  const handleRemoveComponent = (index: number) => {
    const newItems = [...items]
    newItems.splice(index, 1)
    onChange(newItems)
  }

  const handleMoveComponent = (index: number, direction: -1 | 1) => {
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
      <div className="border rounded-md p-4 flex items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground mr-2" />
        <span className="text-sm text-muted-foreground">Memuat dynamic zone...</span>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {label && <Label className="font-bold text-foreground">{label}</Label>}

      <div className="space-y-4">
        {items.length === 0 ? (
          <div className="border border-dashed border-border rounded-lg p-8 flex flex-col items-center justify-center text-center bg-muted/10">
            <ListPlus className="h-8 w-8 text-muted-foreground/50 mb-3" />
            <h3 className="text-sm font-medium text-foreground">Belum ada komponen</h3>
            <p className="text-xs text-muted-foreground mt-1 mb-4">
              Tambahkan komponen untuk menyusun dynamic zone ini.
            </p>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="rounded-xl h-8 text-xs font-semibold cursor-pointer">
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Tambah Komponen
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
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((item, index) => {
              const compDef = components.find((c) => c.slug === item.__component)
              const compName = compDef ? compDef.name : item.__component
              const itemKey = item._uid || item.id || `${item.__component}-${index}`
              const isCollapsed = collapsedKeys.has(itemKey)

              return (
                <div key={itemKey} className="flex gap-2 items-start relative group">
                  <div className="mt-3 flex flex-col gap-1">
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
                  <div className="flex-1 border border-border/80 rounded-2xl overflow-hidden bg-card shadow-xs">
                    <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-muted/20 border-b border-border/60">
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleCollapse(itemKey)}
                        className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <span className="uppercase text-[10px] tracking-wider font-bold text-primary truncate">
                          {compName}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono">#{index + 1}</span>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={isCollapsed ? `Buka komponen ${compName}` : `Lipat komponen ${compName}`}
                          onClick={() => toggleCollapse(itemKey)}
                          className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {isCollapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Hapus komponen ${compName}`}
                          className="h-7 w-7 rounded-lg text-destructive hover:bg-destructive/10 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
                          onClick={() => handleRemoveComponent(index)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    {!isCollapsed && (
                      <div className="p-3">
                        <ComponentField
                          tenantSlug={tenantSlug}
                          componentSlug={item.__component}
                          prefetchedDefinition={compDef?.fields ? compDef : undefined}
                          allowAi={allowAi}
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

            <div className="flex justify-center pt-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" className="w-full border-dashed border-border/80 bg-muted/10 hover:bg-muted/30 rounded-2xl py-6 cursor-pointer">
                    <Plus className="h-4 w-4 mr-2 text-muted-foreground" />
                    <span className="text-muted-foreground font-semibold text-xs">Tambah ke Dynamic Zone</span>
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
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
