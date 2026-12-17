import crypto from "crypto"
import { normalizeAndValidateHostFormat } from "@/lib/byo-infra-validation"

export interface ProvisioningOptions {
  host: string
  dbPort?: number
  storagePort?: number
  storageConsolePort?: number
  dbName?: string
  /** Optional platform IP/CIDR allowed through UFW for PostgreSQL instead of 0.0.0.0/0. */
  allowedSourceIp?: string
}

export interface ProvisioningResult {
  databaseUrl: string
  storageConfig: {
    endpoint: string
    accessKey: string
    secretKey: string
    bucket: string
  }
}

function assertSafePort(port: number, label: string): number {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid ${label} port: ${port}`)
  }
  return port
}

/**
 * Builds the idempotent bash installation script to be executed remotely on the client's VPS.
 */
export function buildProvisioningScript(opts: ProvisioningOptions): {
  script: string
  dbPass: string
  minioAccess: string
  minioSecret: string
  dbName: string
  bucket: string
} {
  const dbPass = crypto.randomBytes(16).toString("hex")
  const minioAccess = "sacms_" + crypto.randomBytes(6).toString("hex")
  const minioSecret = crypto.randomBytes(20).toString("hex")
  const dbName = opts.dbName || "sacms_master"
  if (!/^[a-zA-Z0-9_]{1,63}$/.test(dbName)) {
    throw new Error("Invalid database name for provisioning")
  }
  const bucket = "sacms-media"
  const dbPort = assertSafePort(opts.dbPort ?? 5432, "db")
  const storagePort = assertSafePort(opts.storagePort ?? 9000, "storage")
  const consolePort = assertSafePort(opts.storageConsolePort ?? 9001, "storageConsole")
  const host = normalizeAndValidateHostFormat(opts.host)
  const rawAllowedIp = (opts.allowedSourceIp || process.env.PUBLIC_GATEWAY_IP || "").trim()
  const safeAllowedSource = /^[0-9a-fA-F.:/]{3,49}$/.test(rawAllowedIp) ? rawAllowedIp : ""
  const ufwDbRule = safeAllowedSource
    ? `$SUDO ufw allow from ${safeAllowedSource} to any port ${dbPort} proto tcp || true`
    : `$SUDO ufw allow ${dbPort}/tcp || true`

  const script = `#!/bin/bash
set -euo pipefail
umask 077

SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  if command -v sudo &> /dev/null && sudo -n true 2>/dev/null; then
    SUDO="sudo"
  else
    echo "[ERROR] User $(whoami) bukan root dan tidak memiliki akses sudo tanpa password (NOPASSWD)."
    echo "Gunakan user root atau tambahkan '$(whoami) ALL=(ALL) NOPASSWD:ALL' di /etc/sudoers."
    exit 1
  fi
fi

echo "[1/5] Memeriksa & Menginstal Docker Engine..."
if ! command -v docker &> /dev/null; then
  echo "Mengunduh dan memasang Docker..."
  curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
  $SUDO sh /tmp/get-docker.sh
  rm -f /tmp/get-docker.sh
  $SUDO systemctl enable --now docker || $SUDO service docker start
else
  echo "Docker sudah terpasang."
fi

echo "[2/5] Menyiapkan direktori penyimpanan SaCMS..."
$SUDO mkdir -p /opt/sacms/postgres_data /opt/sacms/minio_data
$SUDO chmod 700 /opt/sacms
cd /opt/sacms

echo "[3/5] Membuat .env & docker-compose.yml terproteksi (chmod 600)..."
$SUDO tee /opt/sacms/.env > /dev/null << 'EOF'
POSTGRES_USER=sacms_admin
POSTGRES_PASSWORD=${dbPass}
POSTGRES_DB=${dbName}
MINIO_ROOT_USER=${minioAccess}
MINIO_ROOT_PASSWORD=${minioSecret}
EOF
$SUDO chmod 600 /opt/sacms/.env

$SUDO tee /opt/sacms/docker-compose.yml > /dev/null << 'EOF'
services:
  postgres:
    image: postgres:17-alpine
    container_name: sacms-postgres
    restart: always
    env_file:
      - .env
    ports:
      - "${dbPort}:5432"
    volumes:
      - /opt/sacms/postgres_data:/var/lib/postgresql/data

  minio:
    image: bitnamilegacy/minio:latest
    container_name: sacms-minio
    restart: always
    command: server /data --console-address ":9001"
    env_file:
      - .env
    ports:
      - "${storagePort}:9000"
      - "127.0.0.1:${consolePort}:9001"
    volumes:
      - /opt/sacms/minio_data:/data
EOF
$SUDO chmod 600 /opt/sacms/docker-compose.yml

echo "[4/5] Menjalankan Container PostgreSQL & MinIO..."
if $SUDO docker compose version &> /dev/null; then
  $SUDO docker compose up -d
else
  $SUDO docker-compose up -d
fi

echo "[5/5] Menunggu MinIO siap & menyiapkan Bucket SaCMS..."
for i in $(seq 1 15); do
  if curl -sf "http://127.0.0.1:${storagePort}/minio/health/live" > /dev/null 2>&1; then
    break
  fi
  sleep 2
done

# Pass MinIO credentials via environment variable (MC_HOST_myminio) rather than CLI arguments
$SUDO docker run --rm --network host \
  -e "MC_HOST_myminio=http://${minioAccess}:${minioSecret}@127.0.0.1:${storagePort}" \
  --entrypoint sh bitnamilegacy/minio-client:latest -c "
  mc mb --ignore-existing myminio/${bucket};
  mc anonymous set download myminio/${bucket};
" || true

# Verifikasi koneksi firewall (PostgreSQL dibatasi ke IP SaCMS bila tersedia; console hanya localhost)
if command -v ufw &> /dev/null && $SUDO ufw status | grep -q "Status: active"; then
  echo "Mengonfigurasi aturan firewall UFW untuk port ${dbPort} dan ${storagePort}..."
  ${ufwDbRule}
  $SUDO ufw allow ${storagePort}/tcp || true
fi

echo ""
echo '===SACMS_PROVISION_SUCCESS==='
printf 'DB_URL=postgresql://sacms_admin:%s@%s:%s/%s\n' '${dbPass}' '${host}' '${dbPort}' '${dbName}'
printf 'STORAGE_ENDPOINT=http://%s:%s\n' '${host}' '${storagePort}'
printf 'STORAGE_ACCESS_KEY=%s\n' '${minioAccess}'
printf 'STORAGE_SECRET_KEY=%s\n' '${minioSecret}'
printf 'STORAGE_BUCKET=%s\n' '${bucket}'
echo '===SACMS_PROVISION_END==='
echo "Provisioning infrastruktur selesai dengan sukses!"
`

  return {
    script,
    dbPass,
    minioAccess,
    minioSecret,
    dbName,
    bucket,
  }
}

/**
 * Parse output from successful provisioning
 */
export function parseProvisioningOutput(output: string): ProvisioningResult | null {
  const match = output.match(/===SACMS_PROVISION_SUCCESS===([\s\S]*?)===SACMS_PROVISION_END===/)
  if (!match) return null

  const section = match[1]
  const dbMatch = section.match(/DB_URL=(.+)/)
  const endpointMatch = section.match(/STORAGE_ENDPOINT=(.+)/)
  const accessKeyMatch = section.match(/STORAGE_ACCESS_KEY=(.+)/)
  const secretKeyMatch = section.match(/STORAGE_SECRET_KEY=(.+)/)
  const bucketMatch = section.match(/STORAGE_BUCKET=(.+)/)

  if (!dbMatch || !endpointMatch || !accessKeyMatch || !secretKeyMatch || !bucketMatch) {
    return null
  }

  return {
    databaseUrl: dbMatch[1].trim(),
    storageConfig: {
      endpoint: endpointMatch[1].trim(),
      accessKey: accessKeyMatch[1].trim(),
      secretKey: secretKeyMatch[1].trim(),
      bucket: bucketMatch[1].trim(),
    },
  }
}
