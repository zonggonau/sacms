import { createHash } from "crypto"
import { describe, expect, it, vi } from "vitest"
import { DEFAULT_CMS_LANDING_JSON } from "@/app/(system)/admin/cms/default-cms-landing"
import { refreshLandingCopy } from "@/lib/landing-copy"
import retiredCopy from "@/lib/landing-retired-copy.json"

const retiredA = "Retired default headline"
const retiredB = "Retired testimonial from a person who does not exist"
const hash = (text: string) => createHash("sha1").update(text).digest("hex").slice(0, 12)

// The real list holds hashes only, so the test registers two strings of its own.
vi.mock("@/lib/landing-retired-copy.json", async (original) => {
  const { createHash: sha } = await import("crypto")
  const actual = (await original()) as { default: string[] }
  const mine = ["Retired default headline", "Retired testimonial from a person who does not exist"]
  return { default: [...actual.default, ...mine.map((t) => sha("sha1").update(t).digest("hex").slice(0, 12))] }
})

const defaults = {
  hero: { headline: "Judul baru", cta_primary: "Buat akun" },
  testimonials: [],
  faqs: [{ question: "Pertanyaan bawaan?", answer: "Jawaban bawaan." }],
  owners: [{ name: "Tim" }],
}

describe("refreshLandingCopy", () => {
  it("replaces a retired default and keeps what an admin typed", () => {
    const result = refreshLandingCopy({ hero: { headline: retiredA, cta_primary: "Daftar sekarang juga" } }, defaults)
    expect(result.hero).toEqual({ headline: "Judul baru", cta_primary: "Daftar sekarang juga" })
  })

  it("replaces a label together with its retired value", () => {
    const about = { metric2_label: "Arsitektur", metric2_value: retiredA, metric3_label: "Klien", metric3_value: "12 instansi" }
    expect(refreshLandingCopy({ about }, { about: { metric2_label: "Berbasis di", metric2_value: "Nabire" } }).about).toEqual({
      metric2_label: "Berbasis di", metric2_value: "Nabire", metric3_label: "Klien", metric3_value: "12 instansi",
    })
  })

  it("drops sample testimonials and keeps real ones", () => {
    const real = { name: "Ibu Maria", content: "Tim redaksi kami memakainya setiap hari." }
    expect(refreshLandingCopy({ testimonials: [{ name: "Contoh", content: retiredB }, real] }, defaults).testimonials).toEqual([real])
    expect(refreshLandingCopy({ testimonials: [{ name: "Contoh", content: retiredB }] }, defaults).testimonials).toEqual([])
  })

  it("keeps team members but clears sample avatars and the bare LinkedIn link", () => {
    const owners = [
      { name: "A", bio: "Pendiri SaCMS di Nabire", avatar_url: "https://api.dicebear.com/7.x/x.svg", linkedin: "https://linkedin.com" },
      { name: "B", avatar_url: "/b.jpg", linkedin: "https://linkedin.com/in/b" },
    ]
    expect(refreshLandingCopy({ owners }, defaults).owners).toEqual([
      { name: "A", bio: "Pendiri SaCMS di Nabire", avatar_url: "", linkedin: "" },
      owners[1],
    ])
  })
})

describe("default landing copy", () => {
  const texts: string[] = []
  const collect = (value: unknown) => {
    if (typeof value === "string") texts.push(value)
    else if (value && typeof value === "object") Object.values(value).forEach(collect)
  }
  collect(DEFAULT_CMS_LANDING_JSON)

  it("is not on the retired list itself", () => {
    expect(texts.filter((text) => text.length >= 12 && retiredCopy.includes(hash(text)))).toEqual([])
  })

  it("has no em dashes, emoji or sample testimonials", () => {
    expect(texts.filter((text) => /—|\p{Extended_Pictographic}/u.test(text))).toEqual([])
    expect(DEFAULT_CMS_LANDING_JSON.testimonials).toEqual([])
  })
})
