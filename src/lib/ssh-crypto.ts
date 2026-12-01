import crypto from "crypto"

const ENC_PREFIX = "enc:v1:"

function getEncryptionKey(): Buffer {
  const secret =
    process.env.INFRA_ENCRYPTION_KEY ||
    process.env.NEXTAUTH_SECRET ||
    process.env.DATABASE_URL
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
export function encryptSecret(plainText: string): string {
  if (!plainText) return ""
  const iv = crypto.randomBytes(12)
  const key = getEncryptionKey()
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)

  let encrypted = cipher.update(plainText, "utf8", "hex")
  encrypted += cipher.final("hex")
  const authTag = cipher.getAuthTag().toString("hex")

  return `${iv.toString("hex")}:${authTag}:${encrypted}`
}

/**
 * Decrypt a secret string previously encrypted with encryptSecret.
 */
export function decryptSecret(encryptedPayload: string): string {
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
  decipher.setAuthTag(authTag)

  let decrypted = decipher.update(encryptedText, "hex", "utf8")
  decrypted += decipher.final("utf8")
  return decrypted
}

/**
 * Encrypt a value with a versioned prefix so encrypted and legacy plaintext
 * values can be distinguished safely at read time.
 */
export function encryptValue(plainText: string): string {
  if (!plainText) return ""
  if (plainText.startsWith(ENC_PREFIX)) return plainText
  return `${ENC_PREFIX}${encryptSecret(plainText)}`
}

/**
 * Decrypt a prefixed encrypted value, or return legacy plaintext as-is.
 */
export function decryptValueIfNeeded(value: string | null | undefined): string {
  if (!value) return ""
  if (!value.startsWith(ENC_PREFIX)) return value
  return decryptSecret(value.slice(ENC_PREFIX.length))
}
