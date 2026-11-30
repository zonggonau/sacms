import { Client, type ConnectConfig } from "ssh2"

export interface SshConfig {
  host: string
  port?: number
  username: string
  password?: string
  privateKey?: string
}

export interface ServerTelemetry {
  osInfo: string
  cpuCores: number
  ramTotalMb: number
  diskTotalGb: number
}

function buildConnectConfig(config: SshConfig): ConnectConfig {
  const conn: ConnectConfig = {
    host: config.host,
    port: config.port || 22,
    username: config.username || "root",
    readyTimeout: 12000,
    keepaliveInterval: 5000,
  }

  if (config.privateKey) {
    conn.privateKey = config.privateKey
  } else if (config.password) {
    conn.password = config.password
  }

  return conn
}

/**
 * Test SSH connection to client VPS and probe hardware/OS specs.
 */
export async function testSshConnection(config: SshConfig): Promise<{
  success: boolean
  message: string
  telemetry?: ServerTelemetry
}> {
  return new Promise((resolve) => {
    const conn = new Client()
    let resolved = false

    const safeResolve = (val: { success: boolean; message: string; telemetry?: ServerTelemetry }) => {
      if (!resolved) {
        resolved = true
        conn.end()
        resolve(val)
      }
    }

    conn.on("ready", () => {
      // Execute telemetries probing command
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
          out += data.toString()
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
        message: err.message || "Gagal menghubungi server via SSH.",
      })
    })

    try {
      conn.connect(buildConnectConfig(config))
    } catch (err: unknown) {
      safeResolve({
        success: false,
        message: err instanceof Error ? err.message : "Gagal inisialisasi koneksi SSH.",
      })
    }
  })
}

/**
 * Execute a remote command or script over SSH with streaming callbacks.
 */
export async function executeSshCommand(
  config: SshConfig,
  command: string,
  onOutput?: (chunk: string) => void
): Promise<{ success: boolean; code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const conn = new Client()
    let stdout = ""
    let stderr = ""

    conn.on("ready", () => {
      conn.exec(command, (err, stream) => {
        if (err) {
          conn.end()
          resolve({ success: false, code: 1, stdout: "", stderr: err.message })
          return
        }

        stream.on("data", (data: Buffer) => {
          const str = data.toString()
          stdout += str
          onOutput?.(str)
        })

        stream.stderr.on("data", (data: Buffer) => {
          const str = data.toString()
          stderr += str
          onOutput?.(str)
        })

        stream.on("close", (code: number) => {
          conn.end()
          resolve({
            success: code === 0,
            code: code ?? 0,
            stdout,
            stderr,
          })
        })
      })
    })

    conn.on("error", (err) => {
      resolve({
        success: false,
        code: 1,
        stdout,
        stderr: err.message || "SSH connection error",
      })
    })

    try {
      conn.connect(buildConnectConfig(config))
    } catch (err: unknown) {
      resolve({
        success: false,
        code: 1,
        stdout,
        stderr: err instanceof Error ? err.message : "Failed to initiate SSH connection",
      })
    }
  })
}
