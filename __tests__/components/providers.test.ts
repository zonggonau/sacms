import { describe, it, expect } from "vitest"
import React from "react"
import { SessionProvider as NextAuthSessionProvider } from "next-auth/react"
import type { Session } from "next-auth"
import { Providers } from "@/components/providers"

function findElementByType(node: React.ReactNode, targetType: unknown): React.ReactElement | null {
  if (!React.isValidElement(node)) return null
  if (node.type === targetType) return node
  const props = node.props as { children?: React.ReactNode }
  if (Array.isArray(props.children)) {
    for (const child of props.children) {
      const found = findElementByType(child, targetType)
      if (found) return found
    }
    return null
  }
  return findElementByType(props.children, targetType)
}

describe("Providers", () => {
  it("passes session={undefined} (never null) to NextAuth SessionProvider when session is omitted", () => {
    const tree = Providers({ children: React.createElement("div", null, "ok") })
    const sessionProvider = findElementByType(tree, NextAuthSessionProvider)

    expect(sessionProvider).not.toBeNull()
    const props = sessionProvider!.props as { session?: Session | null }
    // Regression guard: NextAuth v4 treats `session={null}` as "already verified
    // logged out" (`hasInitialSession = props.session !== undefined`), skipping
    // `/api/auth/session` and locking every client page to `status: "unauthenticated"`.
    expect(props.session).toBeUndefined()
  })

  it("forwards an explicit session object when provided", () => {
    const mockSession = {
      user: { id: "u1", email: "admin@sacms.cloud", role: "super_admin" },
      expires: "2099-01-01T00:00:00.000Z",
    } as unknown as Session
    const tree = Providers({ children: React.createElement("div", null, "ok"), session: mockSession })
    const sessionProvider = findElementByType(tree, NextAuthSessionProvider)

    expect(sessionProvider).not.toBeNull()
    const props = sessionProvider!.props as { session?: Session | null }
    expect(props.session).toBe(mockSession)
  })
})
