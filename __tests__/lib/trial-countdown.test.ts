import { describe, expect, it } from "vitest"
import { splitRemaining } from "@/lib/trial-countdown"

describe("splitRemaining", () => {
  it("splits a partial trial into days and clock parts", () => {
    expect(splitRemaining((6 * 86400 + 3661) * 1000 + 500)).toEqual({ days: 6, hours: 1, minutes: 1, seconds: 1, done: false })
  })

  it("stops at zero", () => {
    expect(splitRemaining(-5000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0, done: true })
  })
})
