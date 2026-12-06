# Multi-locale content (branch `feature/multi-locale`)

Status: foundation only. Not deployed. CI deploys only `master`, `develop`, `aisacms`.

## Decisions

- The built-in catalog in `src/lib/content-locales.ts` has three slots: `id` (Bahasa Indonesia), `en` (English),
  and `local` (Bahasa Daerah). The regional language has no standard code here. The workspace names it through
  `TenantLocale.name`, so one workspace can use Biak, Nabire, or any other regional language.
- A workspace stores content in any subset of these slots. One language is the default.
- Each content entry is one row with a `locale`. Translations of the same entry share a `documentId`.
- Existing rows keep `locale = "id"`, which is the language they were written in.
- The catalog is fixed in code for now. Per-workspace enabling lives in `TenantLocale`.

## Done on this branch

- `src/lib/content-locales.ts`: catalog of `id`, `en`, `local`; `normalizeLocaleCode` (accepts `EN`, `en-US`); `DEFAULT_LOCALE = "id"`.
- Prisma: `TenantLocale` model (`tenant_locales`), `Tenant.locales`, `ContentEntry.locale` (default `"id"`) with `@@index([tenantId, locale])`.
- Tests: `__tests__/lib/content-locales.test.ts`.

## Not done yet (next steps, in order)

1. **Single Type per locale.** `TenantSingleTypeAssignment` needs `locale` and the unique becomes
   `[tenantId, singleTypeId, locale]`. About 20 call sites use `tenantId_singleTypeId` today
   (`src/actions/single-types.ts`, public single route, site-settings, demo-tenant, MCP tools, backup,
   provisioning, and tests). Each needs the locale in its key.
2. **Entry service.** `createContentEntry` / update take `locale` (default: workspace default). Duplicate
   `[tenantId, documentId, locale]` is refused, not silently overwritten.
3. **Public API.** `?locale=` selects the language and falls back to the default when the entry has no
   translation. Responses include the entry's `locale`.
4. **Admin and CMS UI.** Language picker per entry, and a settings page for enabled languages.
5. **MCP and SDK.** Workspace/Global MCP tools and `@sacms/sdk` accept `locale`.
6. **Migration.** Deploy runs `prisma db push`, not migrations. Before merging to `develop`, take a backup,
   check that no existing row has a locale outside the catalog, and confirm the new index build time on the
   production data size.
