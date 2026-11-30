import { describe, it, expect } from "vitest"
import { encryptSecret, decryptSecret } from "@/lib/ssh-crypto"
import { buildProvisioningScript, parseProvisioningOutput } from "@/lib/provisioning-script"

describe("Infrastructure SSH & Provisioning Helpers", () => {
  it("should encrypt and decrypt SSH secrets with AES-256-GCM", () => {
    const rawSecret = "super-secret-password-12345!@#"
    const encrypted = encryptSecret(rawSecret)

    expect(encrypted).not.toBe(rawSecret)
    expect(encrypted.split(":").length).toBe(3)

    const decrypted = decryptSecret(encrypted)
    expect(decrypted).toBe(rawSecret)
  })

  it("should build provisioning script containing Docker, Postgres and MinIO", () => {
    const res = buildProvisioningScript({
      host: "10.0.0.50",
      dbPort: 5432,
      storagePort: 9000,
      storageConsolePort: 9001,
      dbName: "sacms_master",
    })

    expect(res.script).toContain("docker")
    expect(res.script).toContain("postgres:17-alpine")
    expect(res.script).toContain("minio/minio:latest")
    expect(res.script).toContain("===SACMS_PROVISION_SUCCESS===")
    expect(res.script).toContain("10.0.0.50")
  })

  it("should parse provisioning script output correctly", () => {
    const mockOutput = `
[1/5] Memeriksa Docker...
[2/5] Menyiapkan direktori...
[3/5] Docker Compose up...
===SACMS_PROVISION_SUCCESS===
DB_URL=postgresql://sacms_admin:secret123@10.0.0.50:5432/sacms_master
STORAGE_ENDPOINT=http://10.0.0.50:9000
STORAGE_ACCESS_KEY=sacms_abc123
STORAGE_SECRET_KEY=secretxyz789
STORAGE_BUCKET=sacms-media
===SACMS_PROVISION_END===
Done!
`
    const parsed = parseProvisioningOutput(mockOutput)
    expect(parsed).not.toBeNull()
    expect(parsed?.databaseUrl).toBe("postgresql://sacms_admin:secret123@10.0.0.50:5432/sacms_master")
    expect(parsed?.storageConfig.endpoint).toBe("http://10.0.0.50:9000")
    expect(parsed?.storageConfig.accessKey).toBe("sacms_abc123")
    expect(parsed?.storageConfig.secretKey).toBe("secretxyz789")
    expect(parsed?.storageConfig.bucket).toBe("sacms-media")
  })
})
