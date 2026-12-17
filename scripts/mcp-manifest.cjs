// Generates docs/mcp/tool-manifest.json: the tool names each MCP server registers.
// Run `node scripts/mcp-manifest.cjs` after adding, renaming or removing a tool.
// __tests__/api/mcp-tool-manifest.test.ts fails when the committed manifest is stale,
// so a tool change always shows up as a reviewable diff.
const fs = require("fs")
const path = require("path")

const ROOT = path.resolve(__dirname, "..")
const FILES = {
  global: "src/app/api/mcp/global-schema/[[...transport]]/route.ts",
  workspace: "src/app/api/mcp/[[...transport]]/route.ts",
  preview: "src/lib/infrastructure/mcp-preview.ts",
}

function toolNames(source) {
  const names = new Set()
  for (const m of source.matchAll(/registerTool\(\s*"([a-z_]+)"/g)) names.add(m[1])
  // Helper that registers a shared name list, e.g. registerOperationStatus("get_operation_status", ...)
  for (const m of source.matchAll(/registerOperationStatus\(\s*"([a-z_]+)"/g)) names.add(m[1])
  return [...names].sort()
}

// Tool modules split out of each route (src/lib/mcp/<server>/*.ts) also register tools.
function sourcesIn(root, dir) {
  const abs = path.join(root, dir)
  if (!fs.existsSync(abs)) return ""
  return fs.readdirSync(abs).filter((f) => f.endsWith(".ts")).map((f) => fs.readFileSync(path.join(abs, f), "utf8")).join("\n")
}

// Preview aliases registered only when `!workspace` (Global MCP only).
const GLOBAL_ONLY_PREVIEW = new Set(["start_website_template_preview", "get_website_template_preview"])

function buildManifest(root = ROOT) {
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8")
  const preview = toolNames(read(FILES.preview))
  const workspacePreview = preview.filter((name) => !GLOBAL_ONLY_PREVIEW.has(name))
  const sharedAgentTeam = toolNames(sourcesIn(root, "src/lib/mcp/agent-team"))
  const developer = toolNames(read("src/lib/mcp/developer-tools.ts"))
  const global = [...new Set([...developer, ...toolNames(read(FILES.global) + sourcesIn(root, "src/lib/mcp/global")), ...preview, ...sharedAgentTeam])].sort()
  const workspace = [...new Set([...developer, ...toolNames(read(FILES.workspace) + sourcesIn(root, "src/lib/mcp/workspace")), ...workspacePreview, ...sharedAgentTeam])].sort()
  return { global, workspace, sharedPreview: workspacePreview }
}

module.exports = { buildManifest, toolNames }

if (require.main === module) {
  const out = path.join(ROOT, "docs/mcp/tool-manifest.json")
  fs.writeFileSync(out, JSON.stringify(buildManifest(), null, 2) + "\n")
  console.log("wrote", out)
}
