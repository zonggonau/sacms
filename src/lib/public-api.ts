import { cache } from "react"
import { DEFAULT_LANDING_PAGE_DATA } from "@/lib/default-landing-page"
import { DEFAULT_CMS_LANDING_JSON } from "@/app/(system)/admin/cms/default-cms-landing"
import { db } from "@/lib/database"
import { refreshLandingCopy } from "@/lib/landing-copy"

function mergeCmsObject<T extends Record<string, any>>(
  raw: unknown,
  fallback: T,
): T {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const merged: Record<string, unknown> = { ...fallback }
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && (typeof v !== "string" || v.trim() !== "")) {
      merged[k] = v
    }
  }
  return merged as T
}

async function getLandingPricing() {
  const defaults = DEFAULT_LANDING_PAGE_DATA
  try {
    const { getAccountPlans, getWorkspacePlans, getAddons, getAiCreditPacks } = await import("@/lib/pricing")
    const [accountPlanRows, workspacePlanRows, addonRows, creditPackRows] = await Promise.all([
      getAccountPlans(),
      getWorkspacePlans(),
      getAddons(),
      getAiCreditPacks(),
    ])

    const pricingAccounts = accountPlanRows.map(p => ({
      name: p.name,
      plan_slug: p.slug,
      price: p.price,
      yearly_price: p.yearlyPrice,
      max_workspaces: p.maxWorkspaces,
      description: p.description || "",
      features: Array.isArray(p.features) ? (p.features as string[]) : [],
      is_popular: p.isPopular,
      cta_text: p.ctaText || "",
      cta_href: p.ctaHref || "",
    }));

    const PLAN_ORDER: Record<string, number> = {
      free: 1,
      starter: 2,
      pro: 3,
      business: 4,
      enterprise: 4,
    }
    const rawPricingWorkspaces = workspacePlanRows.map(p => ({
      name: p.name,
      plan_slug: p.slug,
      price: p.price,
      yearly_price: p.yearlyPrice,
      max_content_types: p.maxContentTypes,
      max_content_entries: p.maxContentEntries,
      max_team_members: p.maxTeamMembers,
      max_storage: p.maxStorageMb,
      max_api_calls: p.maxApiCalls,
      fair_use_bandwidth_gb: p.fairUseBandwidthGb,
      description: p.description || "",
      features: Array.isArray(p.features) ? (p.features as string[]) : [],
      is_popular: p.slug === "pro",
    }))
    const pricingWorkspacesList = rawPricingWorkspaces.length > 0
      ? rawPricingWorkspaces
      : [...defaults["sacms-workspace-pricing"]]

    const pricingWorkspaces = pricingWorkspacesList.sort((a: any, b: any) => {
      const slugA = (a.plan_slug || a.id || "").toLowerCase()
      const slugB = (b.plan_slug || b.id || "").toLowerCase()
      return (PLAN_ORDER[slugA] || 99) - (PLAN_ORDER[slugB] || 99) || (Number(a.price) || 0) - (Number(b.price) || 0)
    });
    const addons = addonRows.map(a => ({
      icon: a.icon || "",
      name: a.name,
      addon_slug: a.slug,
      description: a.description || "",
      price: a.price,
      price_label: a.priceLabel || "",
      unit: a.unit || "",
      feature_key: a.featureKey || "",
      plan_slug: a.checkoutAlias || "",
      yearly_price: a.yearlyPrice,
      is_topup: a.isTopup,
      quota_type: a.quotaType || "",
      amount_units: a.amountUnits !== null && a.amountUnits !== undefined ? Number(a.amountUnits) : undefined,
      billing_period: a.billingPeriod || "",
      features: Array.isArray(a.features) ? a.features : [],
    }));
    const creditPacks = creditPackRows.map(p => ({
      name: p.name,
      credits: p.credits,
      price: p.price,
      description: p.description || "",
    }))
    return { pricingAccounts, pricingWorkspaces, addons, creditPacks }
  } catch (error) {
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
      console.warn("[LandingPricing] Catalog lookup failed:", error)
    }
    return {
      pricingAccounts: [],
      pricingWorkspaces: [...defaults["sacms-workspace-pricing"]],
      addons: [],
      creditPacks: [],
    }
  }
}

export const getLandingData = cache(async function getLandingData() {
  const pricing = getLandingPricing()
  try {
    // Platform-level content (the "sacms-landing-page" Single Type and the
    // "posts" Collection) now lives entirely at tenantId: null — it has no
    // workspace owner at all since the former "SaCMS Global" tenant was
    // retired. Both the schema rows AND their data assignment are null here,
    // unlike before when only the schema was null and the data assignment
    // was scoped to that tenant's id.
    const singleTypes = await db.singleType.findMany({
      where: { tenantId: null, draftTemplateId: null },
      include: {
        tenants: {
          where: { tenantId: null }
        }
      }
    })

    const singleTypesData = singleTypes.reduce((acc, st) => {
      let data = st.tenants[0]?.data || {}
      if (typeof data === 'string') {
        try { data = JSON.parse(data) } catch (e) {}
      }
      acc[st.slug] = data
      return acc
    }, {} as Record<string, any>)

    const contentTypes = await db.contentType.findMany({
      where: { tenantId: null, draftTemplateId: null }
    })

    // Landing page teaser: exactly 9 (3x3 on the 3-column grid
    // TemplateGallery renders) — the full catalog is at /templates (see
    // getPublishedWebsiteTemplates below), linked from a "Lihat Semua
    // Template" CTA under this teaser.
    const websiteTemplateRows = await db.websiteTemplate.findMany({
      where: { published: true, deletedAt: null, isStarter: false },
      select: { id: true, name: true, slug: true, icon: true, description: true, demoUrl: true },
      orderBy: { createdAt: "desc" },
      take: 9,
    })

    // status: "PUBLISHED" is required — this feeds every public marketing
    // page (blog list, blog detail, generateStaticParams). Without it, a
    // Draft blog post (or any other tenantId:null collection entry) was
    // fully visible and even statically pre-rendered on the live site the
    // moment it was created, with no way to actually keep it unpublished.
    const contentEntries = await db.contentEntry.findMany({
      where: { tenantId: null, deletedAt: null, status: "PUBLISHED" },
      orderBy: { publishedAt: "desc" },
      take: 200,
    })

    const collectionsData = contentTypes.reduce((acc, ct) => {
      const entries = contentEntries.filter(e => e.contentTypeId === ct.id).map(e => {
        let data = e.data;
        if (typeof data === 'string') {
          try { data = JSON.parse(data) } catch (e) {}
        }
        return data;
      })
      acc[ct.slug] = entries
      return acc
    }, {} as Record<string, any>)

    // Mapping format baru: "sacms-landing-page" berisi object komplit dari /admin/cms
    const def = DEFAULT_LANDING_PAGE_DATA
    const cmsDef = DEFAULT_CMS_LANDING_JSON
    const lp = refreshLandingCopy(singleTypesData?.["sacms-landing-page"] || {}, cmsDef)

    return {
      hero: mergeCmsObject(lp.hero, cmsDef.hero),
      templatesIntro: mergeCmsObject(lp.templates_intro, cmsDef.templates_intro),
      aiAgentFrontend: mergeCmsObject(lp.ai_agent_frontend, cmsDef.ai_agent_frontend),
      techIntro: mergeCmsObject(lp.tech_intro, cmsDef.tech_intro),
      fiturHeader: mergeCmsObject(lp.fitur_header, cmsDef.fitur_header),
      hargaHeader: mergeCmsObject(lp.harga_header, cmsDef.harga_header),
      tentangHeader: mergeCmsObject(lp.tentang_header, cmsDef.tentang_header),
      features: (lp.features && lp.features.length > 0) ? lp.features : [...cmsDef.features],
      ...await pricing,
      workflow: (lp.workflows && lp.workflows.length > 0) ? lp.workflows : [...cmsDef.workflows],
      faq: (lp.faqs && lp.faqs.length > 0) ? lp.faqs : [...cmsDef.faqs],
      whatsapp: mergeCmsObject(lp.whatsapp, cmsDef.whatsapp),
      about: mergeCmsObject(lp.about, cmsDef.about),
      owners: (lp.owners && lp.owners.length > 0) ? lp.owners : [...cmsDef.owners],
      blogs: (collectionsData?.["posts"] && collectionsData["posts"].length > 0) 
        ? collectionsData["posts"] 
        : (lp.blogs && lp.blogs.length > 0 ? lp.blogs : def["sacms-blogs"] || []),
      testimonials: (lp.testimonials && lp.testimonials.length > 0) ? lp.testimonials : [...cmsDef.testimonials],
      sectors: (lp.sectors && lp.sectors.length > 0) ? lp.sectors : [...cmsDef.sectors],
      websiteTemplates: websiteTemplateRows.map(t => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        icon: t.icon,
        description: t.description || "",
        demoUrl: t.demoUrl || null,
      })),
      localPride: mergeCmsObject(lp.local_pride, cmsDef.local_pride),
      cta: mergeCmsObject(lp.cta_banner, cmsDef.cta_banner),
      footer: mergeCmsObject(lp.footer, cmsDef.footer),
      papuaHero: null,
      papuaVisionMission: null,
      papuaChallenges: [],
      papuaTechStack: [],
      papuaConnectedSites: [],
      papuaInitiatives: [],
    }
  } catch (err: any) {
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
      console.warn("[LandingData] Database query fallback:", err?.message || err)
    }
    return { ...getDefaultData(), ...await pricing }
  }
})


/**
 * The full published Website Template catalog — for the /templates
 * gallery page, as opposed to getLandingData()'s own 6-item teaser (same
 * underlying table, no artificial cap here).
 */
export const getPublishedWebsiteTemplates = cache(async function getPublishedWebsiteTemplates() {
  const rows = await db.websiteTemplate.findMany({
    where: { published: true, deletedAt: null, isStarter: false },
    select: { id: true, name: true, slug: true, icon: true, description: true, demoUrl: true },
    orderBy: { createdAt: "desc" },
  })
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    slug: t.slug,
    icon: t.icon,
    description: t.description || "",
    demoUrl: t.demoUrl || null,
  }))
})

function getDefaultData() {
  const landing = DEFAULT_LANDING_PAGE_DATA;
  const cmsDef = DEFAULT_CMS_LANDING_JSON;
  return {
    hero: cmsDef.hero,
    templatesIntro: cmsDef.templates_intro,
    aiAgentFrontend: cmsDef.ai_agent_frontend,
    techIntro: cmsDef.tech_intro,
    fiturHeader: cmsDef.fitur_header,
    hargaHeader: cmsDef.harga_header,
    tentangHeader: cmsDef.tentang_header,
    features: [...cmsDef.features],
    workflow: [...cmsDef.workflows],
    faq: [...cmsDef.faqs],
    whatsapp: cmsDef.whatsapp,
    about: cmsDef.about,
    owners: [...cmsDef.owners],
    blogs: landing["sacms-blogs"] || [],
    testimonials: [...cmsDef.testimonials],
    sectors: [...cmsDef.sectors],
    websiteTemplates: [],
    localPride: cmsDef.local_pride,
    cta: cmsDef.cta_banner,
    footer: cmsDef.footer,
    papuaHero: null,
    papuaVisionMission: null,
    papuaChallenges: [],
    papuaTechStack: [],
    papuaConnectedSites: [],
    papuaInitiatives: [],
  }
}
