import { describe, it, expect } from "vitest"
import { serializeSchemaFieldOptions } from "@/lib/schema-field-serializer"
import { isPrivateIp } from "@/lib/safe-url"
import { parseMcpResource } from "@/lib/mcp/oauth/protocol"
import { sanitizeCustomWebhookHeaders, redactSensitiveHeaders } from "@/lib/webhooks"

describe("Developer Portal Remediation — Regression Suite", () => {
  describe("serializeSchemaFieldOptions", () => {
    it("always returns a plain object and strips _choicesInput without mutating input", () => {
      const originalOpts = {
        showInCms: true,
        aiAssist: "write",
        choices: ["A", "B"],
        _choicesInput: "A, B, ",
      }
      const field = {
        type: "select",
        options: originalOpts,
        showInCms: true,
      }
      const result = serializeSchemaFieldOptions(field)
      expect(typeof result).toBe("object")
      expect(result).not.toBe(originalOpts)
      expect(result._choicesInput).toBeUndefined()
      expect(result.choices).toEqual(["A", "B"])
      expect(result.aiAssist).toBe("write")
      expect(originalOpts._choicesInput).toBe("A, B, ")
    })

    it("parses comma-separated choices for multiselect and tags", () => {
      const multi = serializeSchemaFieldOptions({
        type: "multiselect",
        options: "Merah, Biru, Hijau",
      })
      expect(multi.choices).toEqual(["Merah", "Biru", "Hijau"])

      const tags = serializeSchemaFieldOptions({
        type: "tags",
        options: "next, prisma",
      })
      expect(tags.choices).toEqual(["next", "prisma"])
    })

    it("allows turning off slug autoGenerate and clears sourceField", () => {
      const res = serializeSchemaFieldOptions({
        type: "slug",
        autoGenerate: false,
        sourceField: "title",
        options: { autoGenerate: true, sourceField: "title" },
      })
      expect(res.autoGenerate).toBe(false)
      expect(res.sourceField).toBe("")
    })

    it("serializes component options consistently", () => {
      const res = serializeSchemaFieldOptions({
        type: "component",
        componentSlug: "hero-section",
        repeatable: true,
        options: {},
      })
      expect(res.componentSlug).toBe("hero-section")
      expect(res.repeatable).toBe(true)
    })
  })

  describe("safe-url IPv6 & extended IPv4 SSRF protection", () => {
    it("blocks expanded, compressed, IPv4-mapped, NAT64, 6to4, ULA, and link-local IPv6 addresses", () => {
      const blocked = [
        "::1",
        "[::1]",
        "0:0:0:0:0:0:0:1",
        "::",
        "::ffff:127.0.0.1",
        "::ffff:7f00:1",
        "[::ffff:169.254.169.254]",
        "fe80::1",
        "[fe80::1%eth0]",
        "fc00::1",
        "fd12:3456:789a::1",
        "ff02::1",
        "64:ff9b::127.0.0.1",
        "2002:7f00:0001::1",
        "2001:0000:4136:e378::1",
        "100::1",
        "198.18.0.1",
        "192.0.2.1",
      ]
      for (const ip of blocked) {
        expect(isPrivateIp(ip), `Expected ${ip} to be blocked`).toBe(true)
      }
    })

    it("allows genuinely public IPv4 and IPv6 addresses", () => {
      const allowed = [
        "1.1.1.1",
        "8.8.8.8",
        "164.68.116.79",
        "2606:4700:4700::1111",
        "2001:4860:4860::8888",
      ]
      for (const ip of allowed) {
        expect(isPrivateIp(ip), `Expected ${ip} to be allowed`).toBe(false)
      }
    })
  })

  describe("parseMcpResource with optional ?profile=", () => {
    const ORIGIN = "https://sacms.cloud"

    it("accepts valid workspace MCP resource URLs with or without profile", () => {
      expect(parseMcpResource(ORIGIN, `${ORIGIN}/api/mcp/w/acme`)).toEqual({
        workspaceSlug: "acme",
      })
      expect(parseMcpResource(ORIGIN, `${ORIGIN}/api/mcp/w/acme?profile=builder`)).toEqual({
        workspaceSlug: "acme",
      })
      expect(parseMcpResource(ORIGIN, `${ORIGIN}/api/mcp/w/acme?profile=content`)).toEqual({
        workspaceSlug: "acme",
      })
      expect(parseMcpResource(ORIGIN, `${ORIGIN}/api/mcp/w/acme?profile=ops`)).toEqual({
        workspaceSlug: "acme",
      })
      expect(parseMcpResource(ORIGIN, `${ORIGIN}/api/mcp/w/acme?profile=full`)).toEqual({
        workspaceSlug: "acme",
      })
    })

    it("rejects unknown query params, invalid profiles, fragments, and userinfo", () => {
      expect(parseMcpResource(ORIGIN, `${ORIGIN}/api/mcp/w/acme?profile=admin`)).toBeNull()
      expect(parseMcpResource(ORIGIN, `${ORIGIN}/api/mcp/w/acme?foo=bar`)).toBeNull()
      expect(parseMcpResource(ORIGIN, `${ORIGIN}/api/mcp/w/acme#frag`)).toBeNull()
      expect(parseMcpResource(ORIGIN, "https://user:pass@sacms.cloud/api/mcp/w/acme")).toBeNull()
    })
  })

  describe("webhook header sanitization & redaction", () => {
    it("blocks reserved transport and system webhook headers", () => {
      const clean = sanitizeCustomWebhookHeaders({
        Host: "evil.example",
        "Content-Type": "text/plain",
        "X-Webhook-Signature": "sha256=fake",
        "X-SaCMS-Event": "spoof",
        "X-Custom-Header": "ok\r\nInjected: 1",
        Authorization: "Bearer super-secret",
      })
      expect(clean.Host).toBeUndefined()
      expect(clean["Content-Type"]).toBeUndefined()
      expect(clean["X-Webhook-Signature"]).toBeUndefined()
      expect(clean["X-SaCMS-Event"]).toBeUndefined()
      expect(clean["X-Custom-Header"]).toBe("ok Injected: 1")
      expect(clean.Authorization).toBe("Bearer super-secret")
    })

    it("redacts sensitive headers before returning to API clients", () => {
      const redacted = redactSensitiveHeaders({
        Authorization: "Bearer top-secret",
        "X-API-Key": "sk-1234",
        "X-Env": "production",
      })
      expect(redacted).toEqual({
        Authorization: "••••••••",
        "X-API-Key": "••••••••",
        "X-Env": "production",
      })
    })
  })
})
