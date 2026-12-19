import Link from "next/link"
import { ArrowRight, Bot, Braces, Code2, MousePointer2, Rocket, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SectionHeading } from "../section-heading"
import type { SectionIntroData } from "../types"

// The clients with a setup guide at /dashboard/[tenant]/developer/mcp.
const CLIENTS = [
  { label: "Claude", icon: Sparkles },
  { label: "Antigravity", icon: Rocket },
  { label: "VS Code", icon: Code2 },
  { label: "Cursor", icon: MousePointer2 },
  { label: "Dyad", icon: Braces },
  { label: "Client MCP lain", icon: Bot },
]

/** Frontend work happens in the user's own AI agent, through MCP. */
export function AiAgentFrontendSection({ data }: { data?: SectionIntroData | null }) {
  return (
    <section className="border-b border-border/60">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-24 space-y-10">
        <SectionHeading title={data?.title} description={data?.description} />
        <ul className="flex flex-wrap justify-center gap-3">
          {CLIENTS.map(({ label, icon: Icon }) => (
            <li
              key={label}
              className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-card px-5 py-3.5 text-base font-semibold text-foreground shadow-sm"
            >
              <Icon className="h-5 w-5 text-primary" aria-hidden />
              {label}
            </li>
          ))}
        </ul>
        <div className="text-center">
          <Button asChild variant="outline" className="h-11 rounded-full px-6 has-[>svg]:px-6 text-sm font-semibold">
            <Link href="/docs">
              Cara menghubungkan AI agent
              <ArrowRight className="ml-1 h-4 w-4" aria-hidden />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  )
}
