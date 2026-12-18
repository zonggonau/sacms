import { describe, it, expect, vi, beforeEach } from "vitest"

const store = new Map<string, string>()
let readOnly = false
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (store.has(name) ? { value: store.get(name) } : undefined),
    set: (name: string, value: string) => {
      if (readOnly) throw new Error("Cookies can only be modified in a Server Action or Route Handler")
      store.set(name, value)
    },
    delete: (name: string) => void store.delete(name),
  }),
}))

const auth = {
  login: vi.fn(),
  me: vi.fn(),
  refresh: vi.fn(),
  logout: vi.fn(),
  register: vi.fn(),
}
vi.mock("../src/next/server", () => ({ getSacms: () => ({ ok: true, client: { auth }, env: { baseUrl: "https://cms.test", tenant: "acme" } }) }))

import { signIn, signOut, getMember, getMemberClient } from "../src/next/auth"

const user = { id: "u1", email: "a@b.test", name: "A", avatar: null, role: "member", status: "active", metadata: null, createdAt: "" }

beforeEach(() => {
  store.clear()
  readOnly = false
  Object.values(auth).forEach((fn) => fn.mockReset())
})

describe("member session", () => {
  it("stores cookies on sign-in and reads the member back", async () => {
    auth.login.mockResolvedValue({ user, accessToken: "acc", refreshToken: "ref", expiresIn: 900 })
    expect(await signIn("a@b.test", "pw")).toEqual({ ok: true, user })
    expect(store.get("sacms_member")).toBe("acc")
    auth.me.mockResolvedValue({ user })
    expect(await getMember()).toEqual(user)
  })
  it("refreshes an expired access token", async () => {
    store.set("sacms_member", "old")
    store.set("sacms_member_refresh", "ref")
    auth.me.mockRejectedValueOnce(new Error("expired")).mockResolvedValueOnce({ user })
    auth.refresh.mockResolvedValue({ accessToken: "new", refreshToken: "ref2", expiresIn: 900 })
    expect(await getMember()).toEqual(user)
    expect(store.get("sacms_member")).toBe("new")
    expect(store.get("sacms_member_refresh")).toBe("ref2")
    expect(auth.refresh).toHaveBeenCalledWith("ref", {})
  })
  it("does not use up the refresh token where cookies are read-only (Server Component)", async () => {
    store.set("sacms_member_refresh", "ref")
    readOnly = true
    auth.refresh.mockResolvedValue({ accessToken: "new", refreshToken: "ref", expiresIn: 900 })
    auth.me.mockResolvedValue({ user })
    expect(await getMember()).toEqual(user)
    expect(auth.refresh).toHaveBeenCalledWith("ref", { rotate: false })
  })
  it("gives a client only to a signed-in member", async () => {
    expect(await getMemberClient()).toBeNull()
    store.set("sacms_member", "acc")
    expect((await getMemberClient())?.getTenant()).toBe("acme")
  })
  it("returns a failure message instead of throwing, and clears cookies on sign-out", async () => {
    auth.login.mockRejectedValue(new Error("Email atau password salah"))
    expect(await signIn("a@b.test", "x")).toEqual({ ok: false, message: "Email atau password salah" })
    store.set("sacms_member", "acc")
    store.set("sacms_member_refresh", "ref")
    auth.logout.mockResolvedValue({ message: "ok" })
    await signOut()
    expect(store.size).toBe(0)
    expect(await getMember()).toBeNull()
  })
})
