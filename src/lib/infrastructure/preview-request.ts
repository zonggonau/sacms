// Sends a request to the site running inside a preview Sandbox, from inside
// that Sandbox. Used to test forms, Server Actions, login and redirects, which
// the public preview proxy does not allow (it answers only GET and HEAD).
// Everything variable arrives through REQ_SPEC, never the script text.

export const PREVIEW_REQUEST_SCRIPT = `
const spec = JSON.parse(process.env.REQ_SPEC || "{}")
const base = process.env.REQ_BASE || "http://127.0.0.1:3000"
const jar = new Map(Object.entries(spec.cookies || {}))
const cookieHeader = () => [...jar].map(([k, v]) => k + "=" + v).join("; ")
const attr = (tag, name) => {
  const m = tag.match(new RegExp("\\\\b" + name + "\\\\s*=\\\\s*(\\"([^\\"]*)\\"|'([^']*)'|([^\\\\s>]+))", "i"))
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : null
}
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
function remember(res) {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : []
  for (const line of list) {
    const [pair] = line.split(";")
    const i = pair.indexOf("=")
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim())
  }
}
function formFields(html) {
  const forms = [...html.matchAll(/<form\\b([^>]*)>([\\s\\S]*?)<\\/form>/gi)]
  const pick = forms[spec.formIndex || 0]
  if (!pick) throw new Error("Tidak ada <form> ke-" + (spec.formIndex || 0) + " di halaman (ditemukan " + forms.length + ").")
  const fields = []
  for (const m of pick[2].matchAll(/<input\\b[^>]*>/gi)) {
    const tag = m[0], name = attr(tag, "name"), type = (attr(tag, "type") || "text").toLowerCase()
    if (!name || ["submit", "button", "image", "file", "reset"].includes(type)) continue
    if ((type === "checkbox" || type === "radio") && !/\\bchecked\\b/i.test(tag)) continue
    fields.push([name, decode(attr(tag, "value") || "")])
  }
  for (const m of pick[2].matchAll(/<textarea\\b([^>]*)>([\\s\\S]*?)<\\/textarea>/gi)) {
    const name = attr(m[1], "name")
    if (name) fields.push([name, decode(m[2])])
  }
  for (const m of pick[2].matchAll(/<select\\b([^>]*)>([\\s\\S]*?)<\\/select>/gi)) {
    const name = attr(m[1], "name")
    if (!name) continue
    const options = [...m[2].matchAll(/<option\\b([^>]*)>([\\s\\S]*?)<\\/option>/gi)]
    const chosen = options.find((o) => /\\bselected\\b/i.test(o[1])) || options[0]
    if (chosen) fields.push([name, decode(attr(chosen[1], "value") ?? chosen[2].trim())])
  }
  const action = attr(pick[1], "action")
  return { fields, action: action && !action.startsWith("javascript:") ? decode(action) : null, method: (attr(pick[1], "method") || "post").toUpperCase() }
}
;(async () => {
  const path = spec.path || "/"
  let method = spec.method || "GET"
  let body, target = path
  const headers = { origin: base, accept: "text/html,application/json,*/*" }
  if (spec.form) {
    const page = await fetch(base + path, { headers: { cookie: cookieHeader() } })
    remember(page)
    const parsed = formFields(await page.text())
    const values = new Map(parsed.fields)
    for (const [k, v] of Object.entries(spec.form)) values.set(k, String(v))
    const data = new FormData()
    for (const [k, v] of values) data.append(k, v)
    body = data
    method = parsed.method === "GET" ? "GET" : "POST"
    target = parsed.action || path
    if (method === "GET") { const q = new URLSearchParams([...values]); target += (target.includes("?") ? "&" : "?") + q; body = undefined }
  } else if (spec.json !== undefined) {
    body = JSON.stringify(spec.json)
    headers["content-type"] = "application/json"
  }
  const url = new URL(target, base + path)
  if (url.origin !== base) throw new Error("Form action mengarah ke luar preview: " + url.origin)
  const res = await fetch(url, { method, body, headers: { ...headers, cookie: cookieHeader() }, redirect: "manual" })
  remember(res)
  const text = await res.text()
  const normalize = (s) => decode(s.replace(/&nbsp;|&#160;/gi, " ")).replace(/\\s+/g, " ").trim()
  const readable = normalize(text.replace(/<script[\\s\\S]*?<\\/script>/gi, " ").replace(/<style[\\s\\S]*?<\\/style>/gi, " ").replace(/<!--[\\s\\S]*?-->/g, "").replace(/<[^>]+>/g, " "))
  const visible = text.replace(/<script[\\s\\S]*?<\\/script>/gi, " ").replace(/<style[\\s\\S]*?<\\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\\s+/g, " ").trim()
  const location = res.headers.get("location")
  process.stdout.write(JSON.stringify({
    method, path: url.pathname + url.search, status: res.status,
    location: location ? location.replace(base, "") : null,
    contentType: res.headers.get("content-type"),
    cookies: Object.fromEntries(jar),
    expectTextFound: spec.expectText ? text.includes(spec.expectText) || readable.includes(normalize(spec.expectText)) : undefined,
    text: visible.slice(0, 3000),
  }))
})().catch((error) => { console.error(String(error && error.message || error)); process.exit(1) })
`
