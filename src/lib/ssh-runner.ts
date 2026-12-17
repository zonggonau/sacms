import { Client, type AuthenticationType, type ConnectConfig } from "ssh2"

export interface SshConfig {
  host: string
  port?: number
  username: string
  privateKey: string
  passphrase?: string
}

export interface ServerTelemetry {
  osInfo: string
  cpuCores: number
  ramTotalMb: number
  diskTotalGb: number
}

const MAX_TELEMETRY_OUTPUT_BYTES = 64 * 1024
const MAX_SSH_OUTPUT_BYTES = 512 * 1024

function appendBoundedOutput(current: string, chunk: string, maxBytes: number): string {
  if (current.length >= maxBytes) return current
  const remaining = maxBytes - current.length
  if (chunk.length <= remaining) return current + chunk
  return `${current}${chunk.slice(0, remaining)}\n...[output truncated at ${Math.round(maxBytes / 1024)} KB]`
}

function sanitizeHost(rawHost: string): string {
  return rawHost
    .trim()
    .replace(/^ssh:\/\//i, "")
    .replace(/\/.*$/, "")
}

export function normalizePrivateKey(rawKey: string): string {
  return rawKey.replace(/\r\n/g, "\n").trim() + "\n"
}

/**
 * Validate SSH private key format before attempting a connection, returning an
 * actionable error message for common user mistakes (e.g. pasting a public key).
 */
export function validatePrivateKey(rawKey: string): string | null {
  const trimmed = rawKey.trim()
  if (!trimmed) {
    return "SSH Private Key wajib diisi."
  }
  if (/^(ssh-rsa|ssh-ed25519|ecdsa-sha2-|sk-ssh-)/i.test(trimmed)) {
    return "Yang Anda tempel adalah SSH Public Key, bukan Private Key. Tempel isi file private key (diawali -----BEGIN ... PRIVATE KEY-----)."
  }
  if (!/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(trimmed) || !/-----END [A-Z0-9 ]*PRIVATE KEY-----/.test(trimmed)) {
    return "Format SSH Private Key tidak valid. Pastikan menyalin seluruh isi key dari -----BEGIN ... PRIVATE KEY----- hingga -----END ... PRIVATE KEY-----."
  }
  return null
}

export function formatSshError(
  err: Error & { level?: string; code?: string },
  config: SshConfig,
  serverAllowedMethods: string[] | null
): string {
  const rawMessage = err.message || "Gagal menghubungi server via SSH."
  const host = sanitizeHost(config.host)
  const port = config.port || 22
  const username = config.username || "root"

  if (
    rawMessage.toLowerCase().includes("encrypted private key") ||
    rawMessage.toLowerCase().includes("passphrase")
  ) {
    return "SSH Private Key terenkripsi passphrase. Gunakan private key tanpa passphrase (buat dengan ssh-keygen -N \"\") atau masukkan passphrase yang benar."
  }

  if (rawMessage.toLowerCase().includes("cannot parse privatekey") || rawMessage.toLowerCase().includes("unsupported key format")) {
    return "Format SSH Private Key tidak dapat dibaca. Pastikan key bertipe OpenSSH/PEM yang valid dan disalin secara utuh."
  }

  if (
    err.level === "client-authentication" ||
    rawMessage.includes("All configured authentication methods failed")
  ) {
    const methods = serverAllowedMethods?.length ? serverAllowedMethods.join(", ") : null

    if (serverAllowedMethods && !serverAllowedMethods.includes("publickey")) {
      return `Server VPS tidak mengizinkan autentikasi SSH Private Key (metode yang diizinkan server: ${methods}). Aktifkan PubkeyAuthentication yes di /etc/ssh/sshd_config.`
    }

    return `Autentikasi SSH Private Key gagal untuk user "${username}". Pastikan public key pasangannya sudah terdaftar di ~/.ssh/authorized_keys milik user "${username}" pada server VPS.`
  }

  if (err.code === "ECONNREFUSED") {
    return `Koneksi ditolak oleh ${host}:${port}. Pastikan layanan SSH aktif dan port SSH benar.`
  }
  if (err.code === "ENOTFOUND") {
    return `Host "${host}" tidak ditemukan. Periksa kembali alamat IP atau hostname VPS.`
  }
  if (err.code === "ETIMEDOUT" || rawMessage.toLowerCase().includes("timed out")) {
    return `Koneksi ke ${host}:${port} timeout. Pastikan IP benar dan port ${port} terbuka di firewall VPS.`
  }

  return rawMessage
}

function prepareSshSession(config: SshConfig): {
  client: Client
  connectConfig: ConnectConfig
  getServerAllowedMethods: () => string[] | null
} {
  const client = new Client()
  let serverAllowedMethods: string[] | null = null

  const plannedMethods: AuthenticationType[] = ["none", "publickey"]
  let methodIndex = 0

  const connectConfig: ConnectConfig = {
    host: sanitizeHost(config.host),
    port: config.port || 22,
    username: config.username || "root",
    privateKey: normalizePrivateKey(config.privateKey),
    ...(config.passphrase ? { passphrase: config.passphrase } : {}),
    readyTimeout: 15000,
    keepaliveInterval: 5000,
    authHandler: (authsLeft, _partialSuccess, next) => {
      const done = next as unknown as (val: AuthenticationType | false) => void

      if (Array.isArray(authsLeft) && authsLeft.length > 0) {
        serverAllowedMethods = authsLeft
      }

      while (methodIndex < plannedMethods.length) {
        const candidate = plannedMethods[methodIndex++]
        if (candidate === "none") {
          done("none")
          return
        }
        if (Array.isArray(authsLeft) && !authsLeft.includes(candidate)) {
          continue
        }
        done(candidate)
        return
      }

      done(false)
    },
  }

  return {
    client,
    connectConfig,
    getServerAllowedMethods: () => serverAllowedMethods,
  }
}

/**
 * Test SSH connection to client VPS using SSH Private Key and probe hardware/OS specs.
 */
export async function testSshConnection(config: SshConfig): Promise<{
  success: boolean
  message: string
  telemetry?: ServerTelemetry
}> {
  const validationError = validatePrivateKey(config.privateKey)
  if (validationError) {
    return { success: false, message: validationError }
  }

  return new Promise((resolve) => {
    const { client: conn, connectConfig, getServerAllowedMethods } = prepareSshSession(config)
    let resolved = false

    const safeResolve = (val: { success: boolean; message: string; telemetry?: ServerTelemetry }) => {
      if (!resolved) {
        resolved = true
        clearTimeout(timeoutId)
        conn.end()
        resolve(val)
      }
    }

    const timeoutId = setTimeout(() => {
      safeResolve({
        success: false,
        message: `Koneksi SSH ke ${sanitizeHost(config.host)}:${config.port || 22} timeout.`,
      })
    }, 30_000)

    conn.on("ready", () => {
      const probeCmd = `
        OS=$(uname -srm 2>/dev/null || echo "Linux");
        if [ -f /etc/os-release ]; then
          . /etc/os-release
          OS="$PRETTY_NAME"
        fi
        CORES=$(nproc 2>/dev/null || grep -c ^processor /proc/cpuinfo 2>/dev/null || echo "1");
        RAM=$(free -m 2>/dev/null | awk '/Mem:/ {print $2}' || echo "0");
        DISK=$(df -BG / 2>/dev/null | awk 'NR==2 {gsub("G",""); print $2}' || echo "0");
        echo "TELEMETRY:$OS|$CORES|$RAM|$DISK"
      `
      conn.exec(probeCmd, (err, stream) => {
        if (err) {
          safeResolve({ success: true, message: "Terhubung ke SSH, tetapi gagal membaca spesifikasi." })
          return
        }

        let out = ""
        stream.on("data", (data: Buffer) => {
          out = appendBoundedOutput(out, data.toString(), MAX_TELEMETRY_OUTPUT_BYTES)
        })

        stream.on("close", () => {
          const match = out.match(/TELEMETRY:(.+)\|(\d+)\|(\d+)\|(\d+)/)
          if (match) {
            safeResolve({
              success: true,
              message: "Koneksi SSH berhasil diverifikasi.",
              telemetry: {
                osInfo: match[1].trim(),
                cpuCores: parseInt(match[2], 10) || 1,
                ramTotalMb: parseInt(match[3], 10) || 0,
                diskTotalGb: parseInt(match[4], 10) || 0,
              },
            })
          } else {
            safeResolve({ success: true, message: "Koneksi SSH berhasil diverifikasi." })
          }
        })
      })
    })

    conn.on("error", (err) => {
      safeResolve({
        success: false,
        message: formatSshError(err, config, getServerAllowedMethods()),
      })
    })

    conn.on("close", () => {
      safeResolve({
        success: false,
        message: "Koneksi SSH ditutup sebelum verifikasi selesai.",
      })
    })

    try {
      conn.connect(connectConfig)
    } catch (err: unknown) {
      safeResolve({
        success: false,
        message:
          err instanceof Error
            ? formatSshError(err, config, getServerAllowedMethods())
            : "Gagal inisialisasi koneksi SSH.",
      })
    }
  })
}

/**
 * Execute a remote command or script over SSH using SSH Private Key with streaming callbacks.
 */
export async function executeSshCommand(
  config: SshConfig,
  command: string,
  onOutput?: (chunk: string) => void
): Promise<{ success: boolean; code: number; stdout: string; stderr: string }> {
  const validationError = validatePrivateKey(config.privateKey)
  if (validationError) {
    return { success: false, code: 1, stdout: "", stderr: validationError }
  }

  return new Promise((resolve) => {
    const { client: conn, connectConfig, getServerAllowedMethods } = prepareSshSession(config)
    let resolved = false
    let stdout = ""
    let stderr = ""

    const safeResolve = (val: { success: boolean; code: number; stdout: string; stderr: string }) => {
      if (!resolved) {
        resolved = true
        clearTimeout(timeoutId)
        conn.end()
        resolve(val)
      }
    }

    const timeoutId = setTimeout(() => {
      safeResolve({
        success: false,
        code: 124,
        stdout,
        stderr: stderr || "SSH command execution timed out (280s).",
      })
    }, 280_000)

    conn.on("ready", () => {
      conn.exec(command, (err, stream) => {
        if (err) {
          safeResolve({ success: false, code: 1, stdout: "", stderr: err.message })
          return
        }

        stream.on("data", (data: Buffer) => {
          const str = data.toString()
          stdout = appendBoundedOutput(stdout, str, MAX_SSH_OUTPUT_BYTES)
          onOutput?.(str)
        })

        stream.stderr.on("data", (data: Buffer) => {
          const str = data.toString()
          stderr = appendBoundedOutput(stderr, str, MAX_SSH_OUTPUT_BYTES)
          onOutput?.(str)
        })

        stream.on("close", (code: number) => {
          safeResolve({
            success: code === 0,
            code: code ?? 0,
            stdout,
            stderr,
          })
        })
      })
    })

    conn.on("error", (err) => {
      safeResolve({
        success: false,
        code: 1,
        stdout,
        stderr: formatSshError(err, config, getServerAllowedMethods()),
      })
    })

    conn.on("close", () => {
      safeResolve({
        success: false,
        code: 1,
        stdout,
        stderr: stderr || "SSH connection closed unexpectedly.",
      })
    })

    try {
      conn.connect(connectConfig)
    } catch (err: unknown) {
      safeResolve({
        success: false,
        code: 1,
        stdout,
        stderr:
          err instanceof Error
            ? formatSshError(err, config, getServerAllowedMethods())
            : "Failed to initiate SSH connection",
      })
    }
  })
}
