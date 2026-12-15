import crypto from "crypto"

const ENC_PREFIX = "enc:v1:"
// Exact AES-256-GCM payload shape: 12-byte IV (24 hex) + 16-byte tag (32 hex) + hex ciphertext
const VALID_ENC_V1_RE = /^enc:v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/i

function getEncryptionKey(): Buffer {
  const secret =
    process.env.INFRA_ENCRYPTION_KEY ||
    process.env.NEXTAUTH_SECRET ||
    (process.env.NODE_ENV !== "production" ? process.env.DATABASE_URL : undefined)
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("INFRA_ENCRYPTION_KEY or NEXTAUTH_SECRET must be configured in production")
    }
    return crypto.createHash("sha256").update("sacms-dev-only-encryption-salt").digest()
  }
  return crypto.createHash("sha256").update(secret).digest()
}

/**
 * Encrypt a secret string (SSH private key, DB URL, S3 secret) using AES-256-GCM.
 */
export function encryptSecret(plainText: string, aad?: string): string {
  if (!plainText) return ""
  const iv = crypto.randomBytes(12)
  const key = getEncryptionKey()
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
  if (aad) {
    cipher.setAAD(Buffer.from(aad, "utf8"))
  }

  let encrypted = cipher.update(plainText, "utf8", "hex")
  encrypted += cipher.final("hex")
  const authTag = cipher.getAuthTag().toString("hex")

  return `${iv.toString("hex")}:${authTag}:${encrypted}`
}

/**
 * Decrypt a secret string previously encrypted with encryptSecret.
 */
export function decryptSecret(encryptedPayload: string, aad?: string): string {
  if (!encryptedPayload) return ""
  const parts = encryptedPayload.split(":")
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted payload format")
  }

  const [ivHex, authTagHex, encryptedText] = parts
  const iv = Buffer.from(ivHex, "hex")
  const authTag = Buffer.from(authTagHex, "hex")
  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error("Invalid encrypted payload parameters")
  }
  const key = getEncryptionKey()

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
  if (aad) {
    decipher.setAAD(Buffer.from(aad, "utf8"))
  }
  decipher.setAuthTag(authTag)

  let decrypted = decipher.update(encryptedText, "hex", "utf8")
  decrypted += decipher.final("utf8")
  return decrypted
}

/**
 * Encrypt a value with a versioned prefix so encrypted and legacy plaintext
 * values can be distinguished safely at read time.
 * Only skips re-encryption when the input matches a structurally valid enc:v1:
 * AES-256-GCM envelope so attacker-controlled plaintext prefixed with "enc:v1:"
 * cannot bypass encryption.
 */
export function encryptValue(plainText: string, aad?: string): string {
  if (!plainText) return ""
  if (VALID_ENC_V1_RE.test(plainText)) return plainText
  return `${ENC_PREFIX}${encryptSecret(plainText, aad)}`
}

/**
 * Decrypt a prefixed encrypted value, or return legacy plaintext as-is.
 */
export function decryptValueIfNeeded(value: string | null | undefined, aad?: string): string {
  if (!value) return ""
  if (!value.startsWith(ENC_PREFIX)) return value
  return decryptSecret(value.slice(ENC_PREFIX.length), aad)
}
