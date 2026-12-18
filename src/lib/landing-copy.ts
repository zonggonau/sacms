import { createHash } from "crypto"
import retiredCopy from "./landing-retired-copy.json"

/**
 * The landing page data saved in the database still holds text that nobody
 * wrote for this site: the old default copy and the original seed, including
 * sample testimonials from people who do not exist. landing-retired-copy.json
 * lists those strings as hashes, so they give way to the current defaults
 * while anything an admin typed at /admin/cms stays.
 */
const RETIRED = new Set<string>(retiredCopy)
const MIN_LENGTH = 12

function isLongText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= MIN_LENGTH
}

function isRetiredText(value: unknown): boolean {
  return isLongText(value) && RETIRED.has(createHash("sha1").update(value.trim()).digest("hex").slice(0, 12))
}

/** True when an item has text and every longer string in it is retired. */
function isRetiredItem(item: unknown): boolean {
  if (!item || typeof item !== "object") return false
  const texts = Object.values(item).filter(isLongText)
  return texts.length > 0 && texts.every(isRetiredText)
}

/** Sample avatars and the bare linkedin.com link the seed put on team members. */
function withoutPlaceholderLinks(owner: unknown): unknown {
  if (!owner || typeof owner !== "object") return owner
  const person = { ...(owner as Record<string, unknown>) }
  if (typeof person.avatar_url === "string" && person.avatar_url.includes("api.dicebear.com")) person.avatar_url = ""
  if (typeof person.linkedin === "string" && /^https?:\/\/(www\.)?linkedin\.com\/?$/.test(person.linkedin)) person.linkedin = ""
  return person
}

export function refreshLandingCopy(
  saved: Record<string, any>,
  defaults: Record<string, any>,
): Record<string, any> {
  const result: Record<string, any> = { ...saved }

  for (const [key, value] of Object.entries(saved)) {
    const fallback = defaults[key]
    if (fallback === undefined) continue

    if (Array.isArray(value)) {
      // Team members are real people: keep them, drop only the sample links.
      if (key === "owners") {
        result[key] = value.map(withoutPlaceholderLinks)
        continue
      }
      const kept = value.filter((item) => !isRetiredItem(item))
      result[key] = kept.length > 0 || value.length === 0 ? kept : [...fallback]
    } else if (value && typeof value === "object") {
      result[key] = Object.fromEntries(
        Object.entries(value).map(([field, text]) => {
          // A label ("Arsitektur") is too short to be listed; it goes with its value.
          const retired = isRetiredText(text) || isRetiredText(value[field.replace(/_label$/, "_value")])
          return [field, retired ? (fallback[field] ?? "") : text]
        }),
      )
    }
  }

  return result
}
