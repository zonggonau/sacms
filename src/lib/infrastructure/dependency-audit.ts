// Checks a website's npm dependencies against the public npm advisory database
// (the same data `npm audit` reads). Only package names and versions are sent.
//
// A release is held only for a CRITICAL advisory on a version that will really
// be installed: an exact version in package.json, or one pinned by
// package-lock.json. A range without a lockfile installs the newest matching
// release, so its lowest version is only worth a warning.

const ADVISORY_URL = "https://registry.npmjs.org/-/npm/v1/security/advisories/bulk"

export interface SourceFile {
  name?: string
  path?: string
  content?: string
}

export interface DependencyFinding {
  package: string
  version: string
  severity: "critical" | "high" | "moderate" | "low"
  title: string
  url: string
  vulnerableVersions: string
  /** False when the version is only the lower bound of a range. */
  exact: boolean
  dev: boolean
}

export interface DependencyAudit {
  status: "pass" | "warn" | "fail"
  detail: string
  findings: DependencyFinding[]
}

interface Dependency {
  name: string
  version: string
  exact: boolean
  dev: boolean
}

const EXACT = /^=?v?(\d+\.\d+\.\d+(?:-[\w.-]+)?)$/
const RANGE_FLOOR = /^(?:\^|~|>=)\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/

function readJson(files: SourceFile[], fileName: string): Record<string, any> | null {
  const file = files.find((f) => (f.name ?? f.path) === fileName)
  if (!file?.content) return null
  try {
    return JSON.parse(file.content)
  } catch {
    return null
  }
}

export function listDependencies(files: SourceFile[]): Dependency[] {
  const manifest = readJson(files, "package.json")
  if (!manifest) return []
  const locked = readJson(files, "package-lock.json")?.packages ?? {}

  const result: Dependency[] = []
  for (const [section, dev] of [["dependencies", false], ["devDependencies", true]] as const) {
    for (const [name, spec] of Object.entries(manifest[section] ?? {})) {
      const pinned = locked[`node_modules/${name}`]?.version
      if (typeof pinned === "string") {
        result.push({ name, version: pinned, exact: true, dev })
        continue
      }
      const value = String(spec).trim()
      const exact = EXACT.exec(value)
      if (exact) {
        result.push({ name, version: exact[1], exact: true, dev })
        continue
      }
      const floor = RANGE_FLOOR.exec(value)
      if (floor) result.push({ name, version: `${floor[1]}.${floor[2] ?? 0}.${floor[3] ?? 0}`, exact: false, dev })
    }
  }
  return result
}

const holdsRelease = (f: DependencyFinding) => f.severity === "critical" && f.exact && !f.dev

function describe(f: DependencyFinding): string {
  return `${f.package}@${f.version}${f.exact ? "" : " (batas bawah rentang)"}${f.dev ? " (dev)" : ""}: ${f.severity}, rentan ${f.vulnerableVersions} — ${f.url}`
}

export async function auditDependencies(files: SourceFile[], fetchImpl: typeof fetch = fetch): Promise<DependencyAudit> {
  const dependencies = listDependencies(files)
  if (dependencies.length === 0) {
    return { status: "warn", detail: "Celah paket TIDAK diperiksa: package.json tidak ada atau tidak terbaca.", findings: [] }
  }

  let advisories: Record<string, Array<{ severity: string; title: string; url: string; vulnerable_versions: string }>>
  try {
    const response = await fetchImpl(ADVISORY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(dependencies.map((d) => [d.name, [d.version]]))),
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    advisories = await response.json()
  } catch (error) {
    const reason = error instanceof Error ? error.message : "tidak diketahui"
    return { status: "warn", detail: `Celah paket TIDAK diperiksa: database advisory npm tidak bisa dihubungi (${reason}). Ulangi pemeriksaan.`, findings: [] }
  }

  const findings: DependencyFinding[] = dependencies.flatMap((d) =>
    (advisories[d.name] ?? []).map((a) => ({
      package: d.name,
      version: d.version,
      severity: a.severity as DependencyFinding["severity"],
      title: a.title,
      url: a.url,
      vulnerableVersions: a.vulnerable_versions,
      exact: d.exact,
      dev: d.dev,
    })),
  )

  const blocking = findings.filter(holdsRelease)
  if (blocking.length > 0) {
    return { status: "fail", detail: `Celah KRITIS, naikkan versinya sebelum rilis: ${blocking.map(describe).join("; ")}`, findings }
  }
  const serious = findings.filter((f) => f.severity === "critical" || f.severity === "high")
  if (serious.length > 0) {
    return { status: "warn", detail: `Celah serius pada paket: ${serious.slice(0, 5).map(describe).join("; ")}${serious.length > 5 ? ` (+${serious.length - 5} lagi)` : ""}`, findings }
  }
  return {
    status: "pass",
    detail: `${dependencies.length} paket diperiksa; tidak ada celah high/critical${findings.length ? ` (${findings.length} tingkat rendah/sedang)` : ""}.`,
    findings,
  }
}
