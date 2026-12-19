import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { encode } from "next-auth/jwt"

const redis = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock("@/lib/redis", () => ({ getRedis: () => redis }))

import { db } from "@/lib/database"
const { proxy } = await import("@/proxy")

const on = { maintenanceMode: "true", maintenanceIpWhitelist: "198.51.100.7", maintenanceMessage: "Sebentar" }
const call = (path: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`http://localhost:3000${path}`, {
    headers: { host: "localhost:3000", "x-forwarded-for": "203.0.113.5", ...headers },
  }))
const cookie = async (role: string, name = "next-auth.session-token") =>
  `${name}=${await encode({ token: { id: "u1", role } as never, secret: process.env.NEXTAUTH_SECRET! })}`

describe("maintenance mode (proxy.ts)", () => {
  let cached: unknown
  beforeEach(() => {
    vi.clearAllMocks()
    cached = on
    redis.get.mockImplementation(async (key: string) => (key === "system:platform-settings" ? cached : null))
    redis.set.mockResolvedValue("OK")
  })

  it("closes the dashboard and the content API to visitors", async () => {
    expect((await call("/dashboard/x")).status).toBe(503)
    expect((await call("/api/public/acme/posts")).status).toBe(503)
  })

  it.each(["/admin/settings", "/api/admin/settings", "/api/auth/session", "/api/cron/publish", "/api/billing/midtrans/webhooks"])(
    "keeps %s reachable, so it can be switched off and no payment is lost",
    async (path) => expect((await call(path)).status).not.toBe(503),
  )

  it("lets a super admin through, but not another signed-in user or a forged cookie", async () => {
    expect((await call("/dashboard/x", { cookie: await cookie("super_admin") })).status).not.toBe(503)
    expect((await call("/dashboard/x", { cookie: await cookie("super_admin", "__Secure-next-auth.session-token") })).status).not.toBe(503)
    expect((await call("/dashboard/x", { cookie: await cookie("user") })).status).toBe(503)
    expect((await call("/dashboard/x", { cookie: "next-auth.session-token=forged" })).status).toBe(503)
  })

  it("lets a whitelisted IP through", async () => {
    expect((await call("/dashboard/x", { "x-forwarded-for": "198.51.100.7" })).status).not.toBe(503)
  })

  it("stays on after the cache entry expires", async () => {
    cached = null
    vi.mocked(db.setting.findMany).mockResolvedValue([{ key: "maintenanceMode", value: "true" }] as never)
    expect((await call("/dashboard/x")).status).toBe(503)
  })
})
