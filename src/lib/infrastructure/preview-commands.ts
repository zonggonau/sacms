// Shell commands run inside a preview Sandbox. A bundle does not need a
// package.json: plain HTML/CSS/JS is served as static files, the way Vercel
// serves it.

const STATIC_SERVER = `
const http = require("node:http"), fs = require("node:fs"), path = require("node:path")
const root = process.cwd()
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain", ".xml": "application/xml" }
const file = (p) => { try { return fs.statSync(p).isFile() ? p : null } catch { return null } }
// A single-page app declares its fallback in vercel.json.
const spa = () => { try { return JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8")).rewrites.some((r) => r.destination === "/index.html") } catch { return false } }
http.createServer((req, res) => {
  let url = "/"
  try { url = decodeURIComponent(req.url.split("?")[0]) } catch {}
  const target = path.join(root, path.normalize("/" + url))
  const hidden = url.split("/").some((part) => part.startsWith(".") || part === "node_modules")
  let found = hidden ? null : file(target) || file(path.join(target, "index.html")) || (spa() ? file(path.join(root, "index.html")) : null)
  const status = found ? 200 : 404
  found = found || file(path.join(root, "404.html"))
  res.writeHead(status, { "content-type": (found && types[path.extname(found)]) || (found ? "application/octet-stream" : "text/plain") })
  if (found) fs.createReadStream(found).pipe(res)
  else res.end("Not found")
}).listen(3000, "127.0.0.1")
`

const STATIC_SERVER_B64 = Buffer.from(STATIC_SERVER).toString("base64")

export const INSTALL_COMMAND = "if [ -f package.json ]; then npm install --no-audit --no-fund; fi"

// Next.js takes --hostname; Vite-based dev servers (Astro, SvelteKit, Nuxt, Remix) take --host.
export const DEV_SERVER =
  `if [ -f package.json ] && grep -qE '"dev" *:' package.json; then ` +
  `if grep -qE '"dev": *"[^"]*next' package.json; then H=--hostname; else H=--host; fi; npm run dev -- $H 127.0.0.1 --port 3000; ` +
  `else echo ${STATIC_SERVER_B64} | base64 -d > /tmp/sacms-static.js && node /tmp/sacms-static.js; fi`

/** Stops whichever dev server holds port 3000. Bracketed so pkill never matches its own shell. */
export const STOP_DEV_SERVER =
  "pkill -f '[n]ext dev|[n]ext-server|[n]pm run dev|[v]ite|[a]stro dev|[n]uxt|[s]acms-static|node [s]erver.mjs' || true; sleep 1"

// The exit code has to survive the output trimming: `cmd | tail` would report tail's.
const keepExit = (command: string, lines: number) => `${command} > /tmp/sacms-cmd.log 2>&1; c=$?; tail -n ${lines} /tmp/sacms-cmd.log; exit $c`

export const typecheckCommand = (lines: number) => `if [ -f tsconfig.json ]; then ${keepExit("npx --no-install tsc --noEmit", lines)}; fi`

export const npmScriptCommand = (script: "lint" | "test" | "build", lines: number) =>
  `if [ ! -f package.json ]; then echo "Situs statis tanpa package.json: tidak ada yang dijalankan."; else ${keepExit(script === "test" ? "npm test" : `npm run ${script}`, lines)}; fi`
