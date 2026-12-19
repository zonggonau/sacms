import { db } from "@/lib/database"
import { CompanyProfileSchema, EMPTY_COMPANY_PROFILE, type CompanyProfile } from "@/lib/proposal-document"

const KEY = "proposal-company-profile"

/** Legal identity printed on offer letters. Stays empty until staff fill it in. */
export async function getCompanyProfile(): Promise<CompanyProfile> {
  const row = await db.setting.findUnique({ where: { key: KEY }, select: { value: true } })
  if (!row) return EMPTY_COMPANY_PROFILE
  try {
    return CompanyProfileSchema.parse(JSON.parse(row.value))
  } catch {
    return EMPTY_COMPANY_PROFILE
  }
}

export async function saveCompanyProfile(profile: CompanyProfile): Promise<void> {
  const value = JSON.stringify(profile)
  await db.setting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value, tenantId: null } })
}
