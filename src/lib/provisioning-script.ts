import crypto from "crypto"

export interface ProvisioningOptions {
  host: string
  dbPort?: number
  storagePort?: number
  storageConsolePort?: number
  dbName?: string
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
  const bucket = "sacms-media"
  const dbPort = opts.dbPort || 5432
  const storagePort = opts.storagePort || 9000
  const consolePort = opts.storageConsolePort || 9001
  const host = opts.host

  const script = `#!/bin/bash
set -e

echo "[1/5] Memeriksa & Menginstal Docker Engine..."
if ! command -v docker &> /dev/null; then
  echo "Mengunduh dan memasang Docker..."
  curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
  sh /tmp/get-docker.sh
  rm -f /tmp/get-docker.sh
  systemctl enable --now docker || service docker start
else
  echo "Docker sudah terpasang."
fi

echo "[2/5] Menyiapkan direktori penyimpanan SaCMS..."
mkdir -p /opt/sacms/postgres_data /opt/sacms/minio_data
cd /opt/sacms

echo "[3/5] Membuat docker-compose.yml..."
cat << 'EOF' > /opt/sacms/docker-compose.yml
version: '3.8'
services:
  postgres:
    image: postgres:17-alpine
    container_name: sacms-postgres
    restart: always
    environment:
      POSTGRES_USER: sacms_admin
      POSTGRES_PASSWORD: ${dbPass}
      POSTGRES_DB: ${dbName}
    ports:
      - "${dbPort}:5432"
    volumes:
      - /opt/sacms/postgres_data:/var/lib/postgresql/data

  minio:
    image: minio/minio:latest
    container_name: sacms-minio
    restart: always
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: ${minioAccess}
      MINIO_ROOT_PASSWORD: ${minioSecret}
    ports:
      - "${storagePort}:9000"
      - "${consolePort}:9001"
    volumes:
      - /opt/sacms/minio_data:/data
EOF

echo "[4/5] Menjalankan Container PostgreSQL & MinIO..."
if docker compose version &> /dev/null; then
  docker compose up -d
else
  docker-compose up -d
fi

echo "[5/5] Menyiapkan Bucket SaCMS di MinIO..."
sleep 4

docker run --rm --network host --entrypoint sh minio/mc -c "
  mc alias set myminio http://127.0.0.1:${storagePort} ${minioAccess} ${minioSecret};
  mc mb --ignore-existing myminio/${bucket};
  mc anonymous set download myminio/${bucket};
" || true

# Verifikasi koneksi firewall sederhana
if command -v ufw &> /dev/null && ufw status | grep -q "Status: active"; then
  echo "Membuka port firewall UFW: ${dbPort}, ${storagePort}, ${consolePort}..."
  ufw allow ${dbPort}/tcp || true
  ufw allow ${storagePort}/tcp || true
  ufw allow ${consolePort}/tcp || true
fi

echo ""
echo "===SACMS_PROVISION_SUCCESS==="
echo "DB_URL=postgresql://sacms_admin:${dbPass}@${host}:${dbPort}/${dbName}"
echo "STORAGE_ENDPOINT=http://${host}:${storagePort}"
echo "STORAGE_ACCESS_KEY=${minioAccess}"
echo "STORAGE_SECRET_KEY=${minioSecret}"
echo "STORAGE_BUCKET=${bucket}"
echo "===SACMS_PROVISION_END==="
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
