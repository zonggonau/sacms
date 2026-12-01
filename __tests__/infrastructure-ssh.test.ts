import { describe, it, expect } from "vitest"
import { encryptSecret, decryptSecret, encryptValue, decryptValueIfNeeded } from "@/lib/ssh-crypto"
import { buildProvisioningScript, parseProvisioningOutput } from "@/lib/provisioning-script"
import { formatSshError, validatePrivateKey } from "@/lib/ssh-runner"

describe("Infrastructure SSH & Provisioning Helpers", () => {
  it("should encrypt and decrypt SSH secrets with AES-256-GCM", () => {
    const rawSecret = "-----BEGIN OPENSSH PRIVATE KEY-----\ntest-key\n-----END OPENSSH PRIVATE KEY-----\n"
    const encrypted = encryptSecret(rawSecret)

    expect(encrypted).not.toBe(rawSecret)
    expect(encrypted.split(":").length).toBe(3)

    const decrypted = decryptSecret(encrypted)
    expect(decrypted).toBe(rawSecret)
  })

  it("should encrypt/decrypt versioned values and remain backwards-compatible with plaintext", () => {
    const dbUrl = "postgresql://sacms_admin:pass123@139.190.109.141:5432/sacms_master"
    const enc = encryptValue(dbUrl)
    expect(enc.startsWith("enc:v1:")).toBe(true)
    expect(enc).not.toContain("pass123")
    expect(encryptValue(enc)).toBe(enc)
    expect(decryptValueIfNeeded(enc)).toBe(dbUrl)
    expect(decryptValueIfNeeded(dbUrl)).toBe(dbUrl)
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
    expect(res.script).toContain("bitnamilegacy/minio:latest")
    expect(res.script).toContain("bitnamilegacy/minio-client:latest")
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

  it("should reject public keys or invalid strings in validatePrivateKey", () => {
    expect(validatePrivateKey("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAItest user@host")).toContain("Public Key")
    expect(validatePrivateKey("my-plain-password")).toContain("tidak valid")
    expect(
      validatePrivateKey("-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----")
    ).toBeNull()
  })

  it("should format SSH Private Key authentication failure clearly", () => {
    const err = Object.assign(new Error("All configured authentication methods failed"), {
      level: "client-authentication",
    })
    const key = "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----"
    const msg = formatSshError(err, { host: "1.2.3.4", username: "root", privateKey: key }, ["publickey"])
    expect(msg).toContain("authorized_keys")
    expect(msg).toContain("root")
  })
})
