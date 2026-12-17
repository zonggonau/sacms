"use client"

import { useMemo } from "react"
import {
  Search,
  CheckCircle2,
  AlertCircle,
  Info,
  Lightbulb,
  Globe,
  Sparkles,
  Loader2,
} from "lucide-react"
import { Progress } from "@/components/ui/progress"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { analyzeSEO } from "@/lib/seo-analyzer"
import { cn } from "@/lib/utils"

interface SEOAnalyzerPanelProps {
  data: Record<string, any>
  fields: any[]
  domain?: string
  onGenerateSeoWithAi?: () => void
  generatingSeo?: boolean
}

export function SEOAnalyzerPanel({
  data,
  fields,
  domain,
  onGenerateSeoWithAi,
  generatingSeo = false,
}: SEOAnalyzerPanelProps) {
  const analysis = useMemo(() => analyzeSEO(data, fields), [data, fields])

  const scoreTone =
    analysis.score >= 80
      ? "text-emerald-600 dark:text-emerald-400"
      : analysis.score >= 55
        ? "text-amber-600 dark:text-amber-400"
        : "text-red-600 dark:text-red-400"

  const scoreLabel =
    analysis.score >= 80 ? "Siap Terbit" : analysis.score >= 55 ? "Perlu Optimasi" : "Belum Optimal"

  return (
    <div className="space-y-4">
      {/* Score Header */}
      <div className="p-3.5 rounded-xl border border-border/80 bg-muted/20 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Search className="h-3.5 w-3.5 text-primary" />
            <span className="text-xs font-bold text-foreground">Skor SEO &amp; AEO</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className={cn("text-[10px] font-bold rounded-full", scoreTone)}>
              {scoreLabel}
            </Badge>
            <span className={cn("text-sm font-black tabular-nums", scoreTone)}>{analysis.score}%</span>
          </div>
        </div>
        <Progress value={analysis.score} className="h-2 rounded-full" />
        {analysis.wordCount > 0 && (
          <p className="text-[10px] text-muted-foreground">
            {analysis.wordCount} kata &middot; estimasi baca {analysis.readingMinutes} menit
          </p>
        )}
      </div>

      {/* 1-Click AI SEO Optimize */}
      {onGenerateSeoWithAi && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={generatingSeo}
          onClick={onGenerateSeoWithAi}
          className="w-full h-8 rounded-xl border-primary/30 text-primary hover:bg-primary/10 text-xs font-bold gap-1.5"
        >
          {generatingSeo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          Optimalkan Meta SEO dengan AI
        </Button>
      )}

      {/* Live Google SERP Preview */}
      <div className="p-3 rounded-xl border border-border/70 bg-background space-y-1">
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <Globe className="h-3 w-3 text-primary" />
          <span className="truncate font-mono">{domain || "website-anda.id"}/{analysis.serpPreview.slug}</span>
        </div>
        <p className="text-xs font-bold text-blue-600 dark:text-blue-400 truncate">
          {analysis.serpPreview.title}
        </p>
        <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
          {analysis.serpPreview.description}
        </p>
      </div>

      {/* Checklist */}
      <div className="space-y-2">
        <p className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">Checklist Optimasi</p>
        <div className="space-y-2">
          {analysis.results.map((res, i) => (
            <div key={i} className="flex items-start gap-2.5 p-2 rounded-xl bg-muted/20 border border-border/50">
              <div
                className={cn(
                  "mt-0.5 rounded-lg p-1 shrink-0",
                  res.status === "good"
                    ? "text-emerald-600 bg-emerald-500/10"
                    : res.status === "warning"
                      ? "text-amber-600 bg-amber-500/10"
                      : "text-red-600 bg-red-500/10",
                )}
              >
                {res.status === "good" ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : res.status === "warning" ? (
                  <Info className="h-3.5 w-3.5" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5" />
                )}
              </div>
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-bold text-foreground leading-tight">{res.label}</p>
                <p className="text-[11px] text-muted-foreground leading-snug">{res.message}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Pro Tip */}
      <div className="p-3 rounded-xl bg-primary/5 border border-primary/15 space-y-1">
        <div className="flex items-center gap-1.5 text-primary">
          <Lightbulb className="h-3.5 w-3.5" />
          <span className="text-[10px] font-bold uppercase tracking-wider">Tips AEO &amp; SEO</span>
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Letakkan jawaban ringkas di paragraf pertama dan pecah bagian panjang dengan heading H2 agar mudah dikutip oleh Google &amp; mesin pencari AI.
        </p>
      </div>
    </div>
  )
}
