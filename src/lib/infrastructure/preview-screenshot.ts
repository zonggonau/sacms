// Takes a screenshot from inside a preview Sandbox. Chromium is installed on
// first use, outside the site's own source.

export const SCREENSHOT_VIEWPORTS = { desktop: { width: 1280, height: 800 }, mobile: { width: 390, height: 844 } } as const

const MAX_HEIGHT = 4000

export const SCREENSHOT_INSTALL =
  "mkdir -p /tmp/sacms-shot && cd /tmp/sacms-shot && { [ -d node_modules/puppeteer-core ] || npm install --no-audit --no-fund puppeteer-core@24 @sparticuz/chromium@138; } > /tmp/sacms-shot-install.log 2>&1 || { tail -n 30 /tmp/sacms-shot-install.log; exit 1; }; " +
  // Amazon Linux has no browser libraries (libnspr4 and others). Install them once when missing; a failure here is not fatal.
  "ldconfig -p 2>/dev/null | grep -q libnspr4 || sudo -n dnf install -y -q nspr nss atk at-spi2-atk cups-libs libdrm libxkbcommon libXcomposite libXdamage libXfixes libXrandr mesa-libgbm pango alsa-lib libxcb libX11 >> /tmp/sacms-shot-install.log 2>&1 || true"

// Everything variable arrives through the environment, never the script text.
export const SCREENSHOT_SCRIPT = `
// @sparticuz/chromium unpacks its bundled shared libraries (libnspr4 and others) only when it believes it runs on AWS Lambda. The Sandbox is Amazon Linux 2023, so say so.
if (!process.env.AWS_EXECUTION_ENV) process.env.AWS_EXECUTION_ENV = "AWS_Lambda_nodejs" + process.versions.node.split(".")[0] + ".x"
const load = require("node:module").createRequire("/tmp/sacms-shot/")
const puppeteer = load("puppeteer-core")
const imported = load("@sparticuz/chromium")
const chromium = imported.default || imported
;(async () => {
  const width = Number(process.env.SHOT_WIDTH), height = Number(process.env.SHOT_HEIGHT)
  const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true })
  try {
    const page = await browser.newPage()
    await page.setViewport({ width, height })
    const response = await page.goto(process.env.SHOT_URL, { waitUntil: "networkidle2", timeout: 45000 })
    const full = process.env.SHOT_FULL === "1" ? Math.min(await page.evaluate(() => document.documentElement.scrollHeight), ${MAX_HEIGHT}) : height
    await page.setViewport({ width, height: Math.max(full, height) })
    const image = await page.screenshot({ type: "jpeg", quality: 60, encoding: "base64" })
    process.stdout.write(JSON.stringify({ status: response ? response.status() : 0, height: Math.max(full, height), image }))
  } finally {
    await browser.close()
  }
})().catch((error) => { console.error(String(error && error.message || error)); process.exit(1) })
`
