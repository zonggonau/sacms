import Image from "next/image"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { SectionHeading } from "../section-heading"
import type { OwnerItem } from "../types"

export function TeamSection({ owners }: { owners: readonly OwnerItem[] }) {
  if (owners.length === 0) return null

  return (
    <section id="team" className="border-b border-border/60 bg-muted/40 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-24 space-y-12">
        <SectionHeading title="Tim" />
        <ul className="flex flex-wrap justify-center gap-5 sm:gap-6">
          {owners.map((owner) => (
            <li key={owner.name} className="rounded-2xl border border-border/70 bg-card shadow-sm flex w-full flex-col sm:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1rem)] items-center gap-5 p-7 text-center">
              {owner.avatar_url && (
                <Image
                  src={owner.avatar_url}
                  alt={`Foto ${owner.name}`}
                  width={104}
                  height={104}
                  className="h-[104px] w-[104px] rounded-full object-cover shrink-0"
                />
              )}
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-foreground">{owner.name}</h3>
                <p className="text-sm font-medium text-primary">{owner.role}</p>
                <div
                  className="mt-3 text-[15px] text-muted-foreground leading-relaxed [&_p]:mb-0"
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(owner.bio) }}
                />
                {owner.linkedin && (
                  <a
                    href={owner.linkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Profil LinkedIn ${owner.name}`}
                    className="inline-flex min-h-11 items-center text-base text-primary underline underline-offset-4"
                  >
                    LinkedIn
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
