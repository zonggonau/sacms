import path from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
  root: __dirname,
  // This package has no CSS; disabling the postcss step also stops Vite
  // from walking up into the parent monorepo's postcss.config.mjs (meant
  // for the Next.js app, not this package) and crashing on it.
  css: { postcss: { plugins: [] } },
  // "server-only" throws outside a React Server Components build; the
  // Next.js layer imports it, so tests swap in an empty module.
  resolve: { alias: { "server-only": path.join(__dirname, "test/stubs/server-only.ts") } },
  test: {
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"],
  },
})
