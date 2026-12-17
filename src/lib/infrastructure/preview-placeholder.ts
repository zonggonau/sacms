/**
 * What a preview sandbox shows before any frontend exists. It takes no side on the framework:
 * the agent replaces these files (and the `dev` script) with whatever it chooses to build with.
 */
export function placeholderPreviewFiles(tenantSlug: string) {
  const server = `import { createServer } from "node:http"

createServer((_req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
  res.end("<!doctype html><title>Preview</title><main><h1>Preview kosong</h1><p>Belum ada frontend untuk ${tenantSlug.replace(/[^a-z0-9-]/gi, "")}.</p></main>")
}).listen(3000, "127.0.0.1")
`
  return [
    { path: "package.json", content: JSON.stringify({ name: "sacms-site", private: true, scripts: { dev: "node server.mjs" } }, null, 2) + "\n", encoding: "utf-8" as const },
    { path: "server.mjs", content: server, encoding: "utf-8" as const },
  ]
}
