import Image from "next/image"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { SectionHeading } from "../section-heading"
import type { OwnerItem } from "../types"

export function TeamSection({ owners }: { owners: readonly OwnerItem[] }) {
  if (owners.length === 0) return null

  return (
    <section id="team" className="border-b border-border scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-8">
        <SectionHeading className="lg:col-span-4" title="Tim" />
        <ul className="lg:col-span-8 divide-y divide-border border-y border-border">
          {owners.map((owner) => (
            <li key={owner.name} className="py-6 flex gap-5">
              {owner.avatar_url && (
                <Image
                  src={owner.avatar_url}
                  alt={`Foto ${owner.name}`}
                  width={72}
                  height={72}
                  className="h-[72px] w-[72px] rounded-md object-cover shrink-0"
                />
              )}
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-foreground">{owner.name}</h3>
                <p className="text-sm text-muted-foreground">{owner.role}</p>
                <div
                  className="mt-2 text-base text-muted-foreground leading-relaxed [&_p]:mb-0"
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
